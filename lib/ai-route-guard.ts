import { aj, classifyArcjetDenial, warnIfArcjetUnconfigured } from "@/lib/arcjet";
import type { z } from "zod";
import { parseJsonBodyWithSchema } from "@/lib/ai-request-schema";
import { withBodyRoom } from "@/lib/body-gate";
import { allowRequest } from "@/lib/rate-limit";

/** A backstop for when Arcjet can't answer. Set above Arcjet's own limit, so normal use never meets it. */
const AI_RUN_LIMIT = [
    { max: 10, windowMs: 60 * 1000 },
    { max: 80, windowMs: 60 * 60 * 1000 },
    // Stopping before any code appears is free, but it still uses the model quota everyone shares.
    { max: 200, windowMs: 24 * 60 * 60 * 1000 },
];

const BODY_LIMIT = [{ max: 30, windowMs: 60 * 1000 }];

/** Reads the body of an AI request, after checking that this person isn't sending too many. */
export async function readAiBody<TSchema extends z.ZodTypeAny>(req: Request, userId: string, schema: TSchema) {
    if (!allowRequest(`ai-body:${userId}`, BODY_LIMIT)) {
        const response = Response.json({ message: "Too many requests at once. Please wait a moment." }, { status: 429 });
        return { ok: false as const, response };
    }
    const read = await withBodyRoom(req, userId, () => parseJsonBodyWithSchema(req, schema));
    return read.ok ? read.value : read;
}

export interface ArcjetGuardOptions {
    req: Request;
    userId: string;
    workspaceId?: string | null;
    promptText: string;
    contextLabel: string;
    extraPayload?: Record<string, unknown>;
}

/**
 * Runs unified Arcjet protection (per-user token bucket rate limiting,
 * prompt injection detection, and credential leak scanning). When Arcjet can't answer, the request
 * continues under this server's own limit.
 */
export async function checkArcjetProtection(
    options: ArcjetGuardOptions
): Promise<Response | null> {
    const { req, userId, workspaceId, promptText, contextLabel, extraPayload } = options;
    warnIfArcjetUnconfigured(contextLabel);

    if (!allowRequest(`ai:${userId}`, AI_RUN_LIMIT)) {
        const denial = classifyArcjetDenial({ reason: { type: "RATE_LIMIT" } });
        return Response.json({ message: denial.message, reason: denial.reasonType }, { status: denial.status });
    }

    if (!process.env.ARCJET_KEY) {
        return null;
    }

    try {
        const arcjetReq = new Request(req.url, {
            method: req.method,
            headers: req.headers,
            body: JSON.stringify({
                workspaceId: workspaceId ?? null,
                userId,
                ...(extraPayload || {}),
            }),
        });

        const decision = await aj.protect(arcjetReq, {
            requested: 1,
            userId,
            detectPromptInjectionMessage: promptText,
            sensitiveInfoValue: promptText,
        });

        if (decision.isErrored?.()) {
            console.warn(`[${contextLabel}] Arcjet errored, failing open:`, decision.reason);
            return null;
        }

        if (decision.isDenied()) {
            const denial = classifyArcjetDenial(decision);
            return Response.json(
                { message: denial.message, reason: denial.reasonType },
                { status: denial.status }
            );
        }
    } catch (err) {
        console.warn(`[${contextLabel}] Arcjet protect threw, failing open:`, err);
    }

    return null;
}
