import { auth } from "@clerk/nextjs/server";
import { NextRequest, NextResponse } from "next/server";
import { GoogleGenAI } from "@google/genai";
import { z } from "zod";
import { db } from "@/lib/prisma";
import { checkArcjetProtection } from "@/lib/ai-route-guard";
import {
    E2B_SANDBOX_TIMEOUT_MS,
    captureSandboxScreenshots,
    connectE2bSandbox,
    verifySandboxOwnership,
} from "@/lib/e2b";
import { runGeminiVisualAudit } from "@/lib/visual-audit";

export const dynamic = "force-dynamic";

const ai = new GoogleGenAI({ apiKey: process.env.GEMINI_API_KEY! });

const VisualAuditRequestSchema = z.object({
    sandboxId: z.string().trim().min(1),
    workspaceId: z.string().trim().min(1),
});

export async function POST(req: NextRequest) {
    const { userId: clerkId } = await auth();
    if (!clerkId) {
        return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
    }

    try {
        const rawBody = await req.json();
        const parsed = VisualAuditRequestSchema.safeParse(rawBody);
        if (!parsed.success) {
            return NextResponse.json(
                { error: "sandboxId and workspaceId are required" },
                { status: 400 }
            );
        }

        const { sandboxId, workspaceId } = parsed.data;

        const ownedWorkspace = await db.workspace.findFirst({
            where: {
                id: workspaceId,
                user: { clerkId },
            },
            select: {
                id: true,
                userId: true,
                fileData: true,
            },
        });

        if (!ownedWorkspace) {
            return NextResponse.json(
                { error: "Forbidden: workspace not found or access denied" },
                { status: 403 }
            );
        }

        const arcjetDenial = await checkArcjetProtection({
            req,
            clerkId,
            userId: ownedWorkspace.userId,
            workspaceId,
            promptText: "Visual UI audit and responsive layout check",
            contextLabel: "visual-audit",
        });
        if (arcjetDenial) {
            return arcjetDenial;
        }

        const ownership = await verifySandboxOwnership(sandboxId, clerkId);
        if (ownership === "forbidden") {
            return NextResponse.json(
                { error: "Forbidden: you do not own this sandbox" },
                { status: 403 }
            );
        }
        if (ownership === "not_found") {
            return NextResponse.json(
                {
                    error: "Sandbox has expired. Restart preview before running Visual Audit.",
                    code: "SANDBOX_EXPIRED",
                },
                { status: 404 }
            );
        }

        const sandbox = await connectE2bSandbox(sandboxId);
        await sandbox.setTimeout(E2B_SANDBOX_TIMEOUT_MS).catch(() => {});

        const screenshot = await captureSandboxScreenshots(sandbox);
        const fileDataObj = ownedWorkspace.fileData as
            | { files?: Record<string, { code?: string }> }
            | null
            | undefined;
        const filePaths = fileDataObj?.files ? Object.keys(fileDataObj.files) : [];

        const critique = await runGeminiVisualAudit({
            client: ai.models,
            screenshot,
            filePaths,
            externalSignal: req.signal,
        });

        return NextResponse.json({
            success: true,
            clean: critique.clean,
            summary: critique.summary,
            issues: critique.issues,
            surgicalFixPrompt: critique.surgicalFixPrompt,
            metrics: screenshot.metrics,
        });
    } catch (error: unknown) {
        console.error("[Visual Audit API Error]:", error);
        const message =
            error instanceof Error && error.message
                ? error.message
                : "Visual UI audit failed";
        return NextResponse.json({ error: message }, { status: 500 });
    }
}
