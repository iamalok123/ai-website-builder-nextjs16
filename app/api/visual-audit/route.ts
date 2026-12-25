import { getViewer } from "@/lib/auth/viewer";
import { claimDailyRun, withUsageTracking } from "@/lib/credits/usage";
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
import { readSmallJson } from "@/lib/request-body";
import { runGeminiVisualAudit } from "@/lib/visual-audit";

export const dynamic = "force-dynamic";
export const maxDuration = 180;

const ai = new GoogleGenAI({ apiKey: process.env.GEMINI_API_KEY! });

const VisualAuditRequestSchema = z.object({
    sandboxId: z.string().trim().min(1),
    workspaceId: z.string().trim().min(1),
});

export async function POST(req: NextRequest) {
    const viewer = await getViewer();
    if (!viewer) {
        return NextResponse.json({ error: "Please sign in to continue." }, { status: 401 });
    }

    let giveBack: (() => Promise<void>) | undefined;
    try {
        const rawBody = await readSmallJson(req);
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
                userId: viewer.userId,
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
            userId: viewer.userId,
            workspaceId,
            promptText: "Visual UI audit and responsive layout check",
            contextLabel: "visual-audit",
        });
        if (arcjetDenial) {
            return arcjetDenial;
        }

        const ownership = await verifySandboxOwnership(sandboxId, viewer);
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

        const claim = await claimDailyRun(viewer.userId, "audit");
        if (!claim.ok) return claim.response;
        giveBack = claim.giveBack;

        const sandbox = await connectE2bSandbox(sandboxId);
        await sandbox.setTimeout(E2B_SANDBOX_TIMEOUT_MS).catch(() => {});

        const screenshot = await captureSandboxScreenshots(sandbox);
        const fileDataObj = ownedWorkspace.fileData as
            | { files?: Record<string, { code?: string }> }
            | null
            | undefined;
        const filePaths = fileDataObj?.files ? Object.keys(fileDataObj.files) : [];

        const critique = await withUsageTracking({ userId: viewer.userId, workspaceId }, () =>
            runGeminiVisualAudit({
                client: ai.models,
                screenshot,
                filePaths,
                externalSignal: req.signal,
            })
        );

        return NextResponse.json({
            success: true,
            clean: critique.clean,
            summary: critique.summary,
            issues: critique.issues,
            surgicalFixPrompt: critique.surgicalFixPrompt,
            metrics: screenshot.metrics,
        });
    } catch (error: unknown) {
        if (!req.signal.aborted) await giveBack?.();
        console.error("[Visual Audit API Error]:", error);
        const errObj = error as {
            result?: { stderr?: string; stdout?: string };
            message?: string;
        };
        const rawDetail =
            errObj?.result?.stderr?.trim() ||
            errObj?.message ||
            "Visual UI audit failed";

        const isPreviewDown = /not responding on port 3000|ECONNREFUSED|status 5\d\d/i.test(
            rawDetail
        );
        if (isPreviewDown) {
            return NextResponse.json(
                {
                    error: "Preview server is not ready yet. Click Restart or wait for preview to finish booting.",
                    code: "PREVIEW_NOT_READY",
                },
                { status: 422 }
            );
        }

        const isBrowserMissing = /libnspr4|shared libraries|executable doesn't exist|playwright/i.test(
            rawDetail
        );
        if (isBrowserMissing) {
            return NextResponse.json(
                {
                    error: "Headless Chromium setup failed in this sandbox. Try Restart preview, or rebuild your E2B template via npm run e2b:build-template.",
                    code: "SANDBOX_CHROMIUM_UNAVAILABLE",
                },
                { status: 503 }
            );
        }

        return NextResponse.json({ error: "The visual check didn't finish. Please try again." }, { status: 500 });
    }
}
