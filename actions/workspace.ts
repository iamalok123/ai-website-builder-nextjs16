"use server";

import { auth } from "@clerk/nextjs/server";
import { redirect } from "next/navigation";
import { revalidatePath } from "next/cache";
import { z } from "zod";
import { db } from "@/lib/prisma";
import { checkUser } from "@/lib/checkUser";
import {
    MAX_WORKSPACE_SNAPSHOTS,
    createPrunedWorkspaceSnapshot,
    decompressWorkspaceFileData,
    hydrateWorkspaceMessages,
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

export async function getWorkspaceUser(): Promise<WorkspaceUser> {
    const { userId: clerkId } = await auth();
    if (!clerkId) redirect("/");

    let user = null;
    try {
        user = await db.user.findUnique({
            where: { clerkId },
            select: { id: true, credits: true, plan: true },
        });
    } catch (err) {
        console.error("[Database Connection Error] Failed to fetch user in getWorkspaceUser:", err);
        throw err;
    }

    if (!user) {
        // Auto-provision via checkUser() to guarantee synchronization
        try {
            const synced = await checkUser();
            if (synced) {
                user = { id: synced.id, credits: synced.credits, plan: synced.plan };
            }
        } catch (err) {
            console.error("[Database Connection Error] Failed to sync user in checkUser:", err);
            throw err;
        }
    }

    if (!user) redirect("/");

    return user;
}

// ─── Get a workspace by id (must belong to the current user) ─────────────────

export async function getWorkspaceById(
    workspaceId: string,
    expectedUserId?: string
): Promise<WorkspaceData & { userId?: string }> {
    const { userId: clerkId } = await auth();
    if (!clerkId) redirect("/");

    let workspace = null;
    try {
        // Single relational query enforces Clerk identity without a redundant user lookup
        workspace = await db.workspace.findFirst({
            where: {
                id: workspaceId,
                user: { clerkId },
            },
            select: {
                id: true,
                title: true,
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
                    take: MAX_WORKSPACE_SNAPSHOTS,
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
): Promise<{ saved: boolean; version?: number; conflict?: boolean }> {
    const { userId: clerkId } = await auth();
    if (!clerkId) return { saved: false };

    if (!workspaceId || !userId) return { saved: false };

    const validated = WorkspaceFileDataSchema.safeParse(fileData);
    if (!validated.success) {
        console.warn("[updateWorkspaceFileData] Rejected malformed fileData payload:", validated.error.flatten());
        return { saved: false };
    }

    // Verify the caller owns this workspace via their Clerk ID
    const user = await db.user.findUnique({
        where: { clerkId },
        select: { id: true },
    });
    if (!user || user.id !== userId) return { saved: false };

    try {
        const updateOp = await db.workspace.updateMany({
            where: {
                id: workspaceId,
                userId,
                ...(typeof expectedVersion === "number" ? { version: expectedVersion } : {}),
            },
            data: {
                fileData: validated.data as never,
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
    fileData?: FileData;
    version?: number;
    snapshots?: WorkspaceSnapshotSummary[];
}> {
    try {
        const { userId: clerkId } = await auth();
        if (!clerkId) {
            return { success: false, error: "Unauthorized" };
        }
        if (!workspaceId || !snapshotId) {
            return { success: false, error: "Workspace ID and Snapshot ID are required" };
        }

        const user = await db.user.findUnique({
            where: { clerkId },
            select: { id: true },
        });
        if (!user) {
            return { success: false, error: "User not found" };
        }

        const workspace = await db.workspace.findUnique({
            where: { id_userId: { id: workspaceId, userId: user.id } },
            select: { id: true, title: true, version: true },
        });
        if (!workspace) {
            return { success: false, error: "Workspace not found" };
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
        const updatedWorkspace = await db.workspace.update({
            where: { id_userId: { id: workspaceId, userId: user.id } },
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
            error: err instanceof Error ? err.message : "Failed to restore snapshot",
        };
    }
}
