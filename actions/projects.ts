"use server";

import { revalidatePath } from "next/cache";
import { db } from "@/lib/prisma";
import { getIdentity, getViewer, requireViewer } from "@/lib/auth/viewer";
import { SIGNED_OUT } from "@/lib/auth/signed-out";
import { hasFeature, upgradeMessage } from "@/lib/plans/entitlements";
import { allowRequest } from "@/lib/rate-limit";
import { deleteUnusedImages } from "@/lib/project-assets";
import { runHub } from "@/lib/run-hub";
import { killE2bSandbox } from "@/lib/e2b";
import type { ProjectSummary } from "@/types/project";

/** Copies are free and all projects share one small database. */
const DUPLICATE_LIMIT = [{ max: 20, windowMs: 60 * 60 * 1000 }];

export type { ProjectSummary } from "@/types/project";

const WORKSPACE_SUMMARY_SELECT = {
    id: true,
    title: true,
    firstPrompt: true,
    messageCount: true,
    createdAt: true,
    updatedAt: true,
} as const;

// ─── Get all workspaces for the current user ──────────────────────────────────

export async function getUserProjects(): Promise<ProjectSummary[]> {
    const { userId } = await requireViewer("/projects");
    const workspaces = await db.workspace.findMany({
        where: { userId },
        select: WORKSPACE_SUMMARY_SELECT,
        orderBy: { updatedAt: "desc" },
    });

    return workspaces.map((w) => ({
        id: w.id,
        title: w.title,
        firstPrompt: w.firstPrompt,
        createdAt: w.createdAt,
        updatedAt: w.updatedAt,
        messageCount: w.messageCount,
    }));
}

// ─── Duplicate a workspace (Standard and Pro) ─────────────────────────────────

export async function duplicateProject(
    workspaceId: string
): Promise<{ success: boolean; id?: string; error?: string; upgrade?: boolean; signedOut?: boolean }> {
    const viewer = await getViewer();
    if (!viewer) return SIGNED_OUT;
    if (!hasFeature(viewer.plan, "duplicate_project")) {
        return { success: false, upgrade: true, error: upgradeMessage("duplicate_project") };
    }
    if (!allowRequest(`duplicate:${viewer.userId}`, DUPLICATE_LIMIT)) {
        return { success: false, error: "That's a lot of copies. Please try again in an hour." };
    }
    try {
        const source = await db.workspace.findFirst({
            where: { id: workspaceId, userId: viewer.userId },
            select: { title: true, fileData: true, firstPrompt: true, instructions: true },
        });
        if (!source) return { success: false, error: "Project not found." };
        if (!source.fileData) return { success: false, error: "This project has nothing to copy yet." };

        const title = source.title || "Untitled project";
        const note = { role: "assistant", content: `This is a copy of "${title}". Tell me what to change.` };
        const copy = await db.workspace.create({
            data: {
                userId: viewer.userId,
                title: `${title.slice(0, 190)} (copy)`,
                fileData: source.fileData,
                firstPrompt: source.firstPrompt,
                instructions: source.instructions,
                messages: [note],
                messageCount: 1,
                messageRecords: { create: { seq: 0, ...note } },
            },
            select: { id: true },
        });
        revalidatePath("/projects");
        return { success: true, id: copy.id };
    } catch (err) {
        console.error("[duplicateProject] failed:", err);
        return { success: false, error: "Couldn't copy the project. Please try again." };
    }
}

// ─── Delete a workspace ───────────────────────────────────────────────────────

export async function deleteProject(workspaceId: string): Promise<{ success: boolean; error?: string; signedOut?: boolean }> {
    try {
        const identity = await getIdentity();
        if (!identity) {
            return SIGNED_OUT;
        }
        const { userId } = identity;
        // Nobody is waiting for its result any more.
        await runHub.stopProject(userId, workspaceId);

        const workspace = await db.workspace.findFirst({
            where: { id: workspaceId, userId },
            select: {
                id: true,
                sandboxId: true,
                messages: true,
                messageRecords: {
                    select: {
                        content: true,
                        imageUrl: true,
                        attachedFiles: true,
                    },
                },
            },
        });

        const deleteOp = await db.workspace.deleteMany({
            where: { id: workspaceId, userId },
        });

        if (deleteOp.count === 0) {
            return { success: false, error: "Project not found or already deleted" };
        }

        if (workspace?.sandboxId) {
            await killE2bSandbox(workspace.sandboxId).catch((err) =>
                console.warn("[deleteProject] Failed to terminate sandbox:", err)
            );
        }

        if (workspace) {
            const storageSources =
                workspace.messageRecords && workspace.messageRecords.length > 0
                    ? workspace.messageRecords
                    : workspace.messages;
            await deleteUnusedImages(storageSources, userId);
        }

        revalidatePath("/projects");
        return { success: true };
    } catch (err: unknown) {
        console.error("[deleteProject Error]:", err);
        return { success: false, error: "Couldn't delete the project. Please try again." };
    }
}
