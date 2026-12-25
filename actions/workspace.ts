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
import {
    createPrunedWorkspaceSnapshot,
    decompressWorkspaceFileData,
    hydrateWorkspaceMessages,
    keepCurrentVersion,
} from "@/lib/workspace-persistence";
import type {
    WorkspaceUser,
    WorkspaceData,
    WorkspaceSnapshotSummary,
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
                snapshots: {
                    orderBy: [{ createdAt: "desc" }, { version: "desc" }],
                    take: PLAN_LIMITS[viewer.plan].versions,
                    select: {
                        id: true,
                        version: true,
                        source: true,
                        summary: true,
                        title: true,
                        createdAt: true,
                    },
                },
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
        snapshots: workspace.snapshots ?? [],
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

// ─── Revert workspace codebase to a stored compressed snapshot checkpoint ────

export async function revertWorkspaceSnapshot(
    workspaceId: string,
    snapshotId: string
): Promise<{
    success: boolean;
    error?: string;
    signedOut?: boolean;
    fileData?: FileData;
    version?: number;
    snapshots?: WorkspaceSnapshotSummary[];
}> {
    try {
        const viewer = await getViewer();
        if (!viewer) {
            return SIGNED_OUT;
        }
        const { userId } = viewer;
        const keep = PLAN_LIMITS[viewer.plan].versions;
        if (!workspaceId || !snapshotId) {
            return { success: false, error: "Workspace ID and Snapshot ID are required" };
        }

        const workspace = await db.workspace.findUnique({
            where: { id_userId: { id: workspaceId, userId } },
            select: { id: true, title: true, version: true },
        });
        if (!workspace) {
            return { success: false, error: "Workspace not found" };
        }

        // Only the versions this plan includes can be restored.
        const available = await db.workspaceSnapshot.findMany({
            where: { workspaceId },
            orderBy: [{ createdAt: "desc" }, { version: "desc" }],
            take: keep,
            select: { id: true },
        });
        if (!available.some((s) => s.id === snapshotId)) {
            return { success: false, error: "This version is not available on your plan." };
        }

        const snapshot = await db.workspaceSnapshot.findFirst({
            where: { id: snapshotId, workspaceId },
            select: {
                id: true,
                version: true,
                title: true,
                fileDataGzip: true,
            },
        });
        if (!snapshot) {
            return { success: false, error: "Snapshot not found" };
        }

        const restoredRaw = decompressWorkspaceFileData(snapshot.fileDataGzip);
        const validated = WorkspaceFileDataSchema.safeParse(restoredRaw);
        if (!validated.success) {
            return { success: false, error: "Snapshot data is corrupted" };
        }

        const restoredFileData: FileData = validated.data;
        await keepCurrentVersion(workspaceId, userId, keep);
        const updatedWorkspace = await db.workspace.update({
            where: { id_userId: { id: workspaceId, userId } },
            data: {
                fileData: restoredFileData as never,
                version: { increment: 1 },
            },
            select: { version: true, title: true },
        });

        const nextVersion = updatedWorkspace.version ?? workspace.version + 1;
        const snapshots = await createPrunedWorkspaceSnapshot({
            workspaceId,
            version: nextVersion,
            source: "revert",
            summary: `Restored v${snapshot.version}`,
            title: updatedWorkspace.title ?? snapshot.title,
            fileData: restoredFileData,
            keep,
        });

        revalidatePath("/projects");
        return {
            success: true,
            fileData: restoredFileData,
            version: nextVersion,
            snapshots,
        };
    } catch (err) {
        console.error("[revertWorkspaceSnapshot] failed:", err);
        return {
            success: false,
            error: "Couldn't restore this version. Please try again.",
        };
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
