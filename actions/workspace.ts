"use server";

import { redirect } from "next/navigation";
import { revalidatePath } from "next/cache";
import { z } from "zod";
import { Prisma } from "@/lib/generated/prisma/client";
import { db } from "@/lib/prisma";
import { storable } from "@/lib/storable";
import { getIdentity, getViewer, requireViewer } from "@/lib/auth/viewer";
import { SIGNED_OUT } from "@/lib/auth/signed-out";
import { hasFeature, MAX_INSTRUCTIONS_LENGTH, PLAN_LIMITS, upgradeMessage } from "@/lib/plans/entitlements";
import { asSavedVersions, goBack, savedVersions } from "@/lib/project-versions";
import { allowRequest } from "@/lib/rate-limit";
import { hydrateWorkspaceMessages } from "@/lib/workspace-persistence";
import type {
    WorkspaceUser,
    WorkspaceData,
    SavedVersion,
    FileData,
} from "@/types/workspace";

export type { WorkspaceUser, WorkspaceData } from "@/types/workspace";

const WorkspaceFileDataSchema = z.object({
    files: z
        .record(
            z.string().min(1).max(260),
            z.object({
                code: z.string(),
            })
        )
        .refine((files) => Object.keys(files).length <= 200, {
            message: "Too many files in workspace payload",
        }),
    dependencies: z.record(z.string(), z.string()).optional().default({}),
    title: z.string().max(200).optional(),
});

// ─── Get the current authenticated user ──────────────────────────────────────

export async function getWorkspaceUser(returnTo = "/"): Promise<WorkspaceUser> {
    const viewer = await requireViewer(returnTo);
    return { id: viewer.userId, credits: viewer.credits, plan: viewer.plan };
}

// ─── Get a workspace by id (must belong to the current user) ─────────────────

export async function getWorkspaceById(
    workspaceId: string,
    expectedUserId?: string
): Promise<WorkspaceData & { userId?: string }> {
    const viewer = await requireViewer(`/workspace?id=${encodeURIComponent(workspaceId)}`);

    let workspace = null;
    try {
        workspace = await db.workspace.findFirst({
            where: {
                id: workspaceId,
                userId: viewer.userId,
            },
            select: {
                id: true,
                title: true,
                instructions: true,
                version: true,
                messages: true,
                fileData: true,
                sandboxId: true,
                activeRequestId: true,
                userId: true,
                messageRecords: {
                    orderBy: { seq: "asc" },
                    select: {
                        role: true,
                        content: true,
                        displayContent: true,
                        imageUrl: true,
                        attachedFiles: true,
                        agentProcess: true,
                    },
                },
                snapshots: savedVersions(PLAN_LIMITS[viewer.plan].versions),
            },
        });
    } catch (err) {
        console.error("[Database Connection Error] Failed to fetch workspace in getWorkspaceById:", err);
        throw err;
    }

    if (!workspace || (expectedUserId && workspace.userId !== expectedUserId)) {
        redirect("/projects");
    }

    const hydratedMessages = hydrateWorkspaceMessages(
        workspace.messages,
        workspace.messageRecords
    );

    return {
        id: workspace.id,
        title: workspace.title,
        instructions: workspace.instructions,
        version: workspace.version ?? 1,
        messages: hydratedMessages,
        fileData: workspace.fileData,
        snapshots: asSavedVersions(workspace.snapshots ?? []),
        sandboxId: workspace.sandboxId,
        activeRequestId: workspace.activeRequestId,
        userId: workspace.userId,
    };
}

// ─── Update workspace file data directly with optimistic version lock ────────

export async function updateWorkspaceFileData(
    workspaceId: string,
    userId: string,
    fileData: FileData,
    expectedVersion?: number
): Promise<{ saved: boolean; version?: number; conflict?: boolean; signedOut?: boolean }> {
    const identity = await getIdentity();
    // Another person signed in from another tab counts as signed out here.
    if (identity?.userId !== userId) return { saved: false, signedOut: true };
    if (!workspaceId) return { saved: false };

    const validated = WorkspaceFileDataSchema.safeParse(fileData);
    if (!validated.success) {
        console.warn("[updateWorkspaceFileData] Rejected malformed fileData payload:", validated.error.flatten());
        return { saved: false };
    }

    try {
        const updateOp = await db.workspace.updateMany({
            where: {
                id: workspaceId,
                userId,
                // Edits need a built project. Otherwise saving one file would make a first build cost a change.
                NOT: { fileData: { equals: Prisma.AnyNull } },
                ...(typeof expectedVersion === "number" ? { version: expectedVersion } : {}),
            },
            data: {
                fileData: storable(validated.data) as never,
                version: { increment: 1 },
            },
        });

        if (updateOp.count === 0) {
            return { saved: false, conflict: typeof expectedVersion === "number" };
        }

        revalidatePath("/projects");
        return {
            saved: true,
            version: typeof expectedVersion === "number" ? expectedVersion + 1 : undefined,
        };
    } catch (e) {
        console.error("Failed to update workspace file data:", e);
        return { saved: false };
    }
}

// ─── Go back to an earlier version ───────────────────────────────────────────

const GO_BACK_LIMIT = [{ max: 20, windowMs: 60_000 }];
const GoBackSchema = z.object({
    workspaceId: z.string().min(1).max(128),
    number: z.number().int().min(1).max(100_000),
    expectedVersion: z.number().int().nonnegative(),
});
const GO_BACK_REFUSALS = {
    missing: "Project not found.",
    building: "A build is running. Wait for it to finish or stop it first.",
    changed: "This project was changed in another tab, so nothing was deleted. Reload to see the newest version.",
    "not-kept": "This version is no longer saved.",
    damaged: "This version can't be opened, so nothing was changed.",
} as const;

/** Makes an earlier version the newest one. Everything after it is deleted: versions, code and chat. */
export async function goBackToVersion(
    workspaceId: string,
    number: number,
    expectedVersion: number
): Promise<{
    success: boolean;
    error?: string;
    signedOut?: boolean;
    conflict?: boolean;
    fileData?: FileData;
    version?: number;
    snapshots?: SavedVersion[];
}> {
    try {
        const viewer = await getViewer();
        if (!viewer) return SIGNED_OUT;
        const asked = GoBackSchema.safeParse({ workspaceId, number, expectedVersion });
        if (!asked.success) return { success: false, error: GO_BACK_REFUSALS["not-kept"] };
        if (!allowRequest(`go-back:${viewer.userId}`, GO_BACK_LIMIT)) {
            return { success: false, error: "Too many requests. Please wait a moment." };
        }
        const result = await goBack({
            ...asked.data,
            userId: viewer.userId,
            keep: PLAN_LIMITS[viewer.plan].versions,
            read: (stored) => WorkspaceFileDataSchema.safeParse(stored).data ?? null,
        });
        if (!result.ok) {
            return { success: false, conflict: result.reason === "changed", error: GO_BACK_REFUSALS[result.reason] };
        }
        revalidatePath("/projects");
        return { success: true, fileData: result.fileData, version: result.version, snapshots: result.snapshots };
    } catch (err) {
        console.error("[goBackToVersion] failed:", err);
        return { success: false, error: "Couldn't go back to this version. Please try again." };
    }
}

// ─── Project instructions (Standard and Pro) ─────────────────────────────────

export async function saveProjectInstructions(
    workspaceId: string,
    instructions: string
): Promise<{ success: boolean; error?: string; upgrade?: boolean; signedOut?: boolean }> {
    const viewer = await getViewer();
    if (!viewer) return SIGNED_OUT;
    if (!hasFeature(viewer.plan, "project_instructions")) {
        return { success: false, upgrade: true, error: upgradeMessage("project_instructions") };
    }
    const parsed = z.string().trim().max(MAX_INSTRUCTIONS_LENGTH).safeParse(instructions);
    if (!parsed.success || typeof workspaceId !== "string") {
        return { success: false, error: `Keep it under ${MAX_INSTRUCTIONS_LENGTH} characters.` };
    }
    try {
        const updated = await db.workspace.updateMany({
            where: { id: workspaceId, userId: viewer.userId },
            data: { instructions: parsed.data || null },
        });
        return updated.count === 1 ? { success: true } : { success: false, error: "Project not found." };
    } catch (err) {
        console.error("[saveProjectInstructions] failed:", err);
        return { success: false, error: "Couldn't save. Please try again." };
    }
}
