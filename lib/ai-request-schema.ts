import { z } from "zod";
import { isDiagnosticPrompt } from "@/lib/error-fixer";
import { readBodyText } from "@/lib/request-body";
import { isSafeExternalUrl } from "@/lib/security";
import { storable } from "@/lib/storable";

/** Room for a few pictures. lib/body-gate.ts limits how many of these are read at the same time. */
export const MAX_AI_JSON_BODY_BYTES = 9.5 * 1024 * 1024;
/** All text of one request together. Every model retry sends it again, on a quota everyone shares. */
export const MAX_REQUEST_TEXT_CHARS = 400_000;
export const MAX_PROMPT_CHARS = 80_000;
/** Enough for an error with its place in the code, too little to smuggle in a project. */
export const AUTO_FIX_PROMPT_CHARS = 12_000;
export const MAX_IMPROVE_PROMPT_CHARS = 30_000;
export const MAX_RESEARCH_TOPIC_CHARS = 4_000;

/** Chosen by the browser and used in addresses and markers, so only plain ids are accepted. */
export const RequestIdSchema = z.string().regex(/^[A-Za-z0-9_-]{1,128}$/);

export const AttachedFileSchema = z.object({
    name: z.string().min(1).max(260),
    type: z.string().min(1).max(160),
    size: z.number().finite().nonnegative().max(20 * 1024 * 1024),
    url: z.string().max(2048).optional(),
    content: z.string().max(200_000).optional(),
    base64: z.string().max(15_000_000).optional(),
});

export const ChatMessageSchema = z.object({
    role: z.enum(["user", "assistant"]),
    content: z.string().max(MAX_PROMPT_CHARS),
    displayContent: z.string().max(4_000).optional(),
    imageUrl: z.string().max(2048).optional(),
    attachedFiles: z.array(AttachedFileSchema).max(10).optional(),
});

export const LooseFileDataSchema = z
    .object({
        title: z.string().max(200).optional(),
        files: z
            .record(
                z.string().max(300),
                z.object({ code: z.string().max(500_000) })
            )
            .refine((obj) => Object.keys(obj).length <= 150, {
                message: "Workspace file count exceeds 150-file limit",
            }),
        dependencies: z.record(z.string().max(160), z.string().max(80)).default({}),
    })
    .passthrough();

export const GenAiCodeRequestSchema = z
    .object({
        workspaceId: z.string().max(128).nullable().optional(),
        requestId: RequestIdSchema.optional(),
        message: ChatMessageSchema.optional(),
        messages: z.array(ChatMessageSchema).max(80).optional(),
        fileData: LooseFileDataSchema.nullable().optional(),
        useWebSearch: z.boolean().optional(),
        /** The builder repairs a crashed preview by itself. Free, so it takes an error report and nothing else. */
        automatic: z.literal(true).optional(),
        /** The save counter of the project the page shows. */
        version: z.number().int().nonnegative().optional(),
    })
    .superRefine((data, ctx) => {
        const hasSingle = Boolean(data.message && data.message.content.trim().length > 0);
        const hasArray = Boolean(data.messages && data.messages.length > 0);
        // The checks read one of them, so the other could carry something unchecked.
        if (data.message && data.messages) {
            ctx.addIssue({ code: "custom", message: "Send either message or messages", path: ["messages"] });
        }
        const textChars = [...(data.messages ?? []), ...(data.message ? [data.message] : [])].reduce(
            (sum, m) => sum + m.content.length + (m.attachedFiles ?? []).reduce((n, f) => n + (f.content?.length ?? 0), 0),
            0
        );
        if (textChars > MAX_REQUEST_TEXT_CHARS) {
            ctx.addIssue({ code: "custom", message: "That's too much text for one request. Attach fewer or smaller files.", path: ["messages"] });
        }
        if (data.automatic) {
            const { message } = data;
            const isReport =
                data.workspaceId &&
                message &&
                isDiagnosticPrompt(message.content) &&
                message.content.length <= AUTO_FIX_PROMPT_CHARS &&
                !message.attachedFiles?.length &&
                !message.imageUrl;
            if (!isReport) ctx.addIssue({ code: "custom", message: "Only a crashed preview can be repaired automatically", path: ["automatic"] });
        }
        if (!hasSingle && !hasArray) {
            ctx.addIssue({
                code: "custom",
                message: "No messages provided",
                path: ["messages"],
            });
        }
    });

export const ImproveRequestSchema = z.object({
    workspaceId: z.string().trim().min(1, "Missing required request fields").max(128),
    userRequest: z.string().trim().min(1, "Missing required request fields").max(MAX_IMPROVE_PROMPT_CHARS),
    displayContent: z.string().trim().max(1000).optional(),
    requestId: RequestIdSchema.optional(),
    fileData: LooseFileDataSchema.optional(),
    useWebSearch: z.boolean().optional(),
    version: z.number().int().nonnegative().optional(),
});

export const ResearchWorkspaceContextSchema = z.object({
    title: z.string().trim().max(200).optional(),
    stack: z.string().trim().max(60).optional(),
    filePaths: z.array(z.string().max(260)).max(60).optional(),
});

export const ResearchRequestSchema = z.object({
    topic: z.string().trim().min(3, "Please enter a clearer research topic").max(MAX_RESEARCH_TOPIC_CHARS),
    workspaceId: z.string().trim().max(128).nullable().optional(),
    depth: z.enum(["standard", "max"]).optional().default("standard"),
    collaborativePlanning: z.boolean().optional().default(false),
    previousInteractionId: z.string().trim().max(256).optional(),
    attachedFiles: z.array(AttachedFileSchema).max(5).optional(),
    workspaceContext: ResearchWorkspaceContextSchema.optional(),
});

/**
 * Reads and validates a JSON request body cleanly with bounded payload size
 * so oversized payloads cannot exhaust Render Free memory.
 */
export async function parseJsonBodyWithSchema<TSchema extends z.ZodTypeAny>(
    req: Request,
    schema: TSchema,
    maxBytes = MAX_AI_JSON_BODY_BYTES
): Promise<{ ok: true; data: z.infer<TSchema> } | { ok: false; response: Response }> {
    let rawText: string | null;
    try {
        rawText = await readBodyText(req, maxBytes);
    } catch {
        return {
            ok: false,
            response: Response.json({ message: "Failed to read request body" }, { status: 400 }),
        };
    }

    if (rawText === null) {
        return {
            ok: false,
            response: Response.json({ message: "Request payload too large" }, { status: 413 }),
        };
    }

    let parsedJson: unknown;
    try {
        parsedJson = storable(JSON.parse(rawText));
    } catch {
        return {
            ok: false,
            response: Response.json({ message: "Malformed JSON request body" }, { status: 400 }),
        };
    }

    const result = schema.safeParse(parsedJson);
    if (!result.success) {
        const firstIssue = result.error.issues[0];
        return {
            ok: false,
            response: Response.json(
                { message: firstIssue?.message || "Invalid request payload" },
                { status: 400 }
            ),
        };
    }

    return { ok: true, data: result.data };
}

const PROMPT_URL_REGEX = /\bhttps?:\/\/[^\s<>"'`)\]]+/gi;

/**
 * Extracts unique, SSRF-safe public HTTP(S) URLs referenced directly in a user prompt
 * (e.g., "Redesign https://linear.app ...") so Gemini `urlContext` only runs on safe public URLs.
 */
export function extractSafePromptUrls(promptText: string, maxUrls = 4): string[] {
    if (!promptText || typeof promptText !== "string") return [];
    const matches = promptText.match(PROMPT_URL_REGEX) || [];
    const valid: string[] = [];
    const seen = new Set<string>();

    for (const raw of matches) {
        const cleaned = raw.replace(/[.,;:!?]+$/, "");
        if (!cleaned || seen.has(cleaned)) continue;
        // Skip Supabase uploaded screenshot/asset URLs (already passed as image/PDF inlineData)
        if (cleaned.includes("supabase.co/storage/v1/object/")) continue;
        if (!isSafeExternalUrl(cleaned, false)) continue;
        seen.add(cleaned);
        valid.push(cleaned);
        if (valid.length >= maxUrls) break;
    }

    return valid;
}
