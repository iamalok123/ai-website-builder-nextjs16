"use server";

import { auth } from "@clerk/nextjs/server";
import { redirect } from "next/navigation";
import { revalidatePath } from "next/cache";
import { z } from "zod";
import { db } from "@/lib/prisma";
import { checkUser } from "@/lib/checkUser";
import type { WorkspaceUser, WorkspaceData, FileData } from "@/types/workspace";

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
                messages: true,
                fileData: true,
                sandboxId: true,
                activeRequestId: true,
                userId: true,
            },
        });
    } catch (err) {
        console.error("[Database Connection Error] Failed to fetch workspace in getWorkspaceById:", err);
        throw err;
    }

    if (!workspace || (expectedUserId && workspace.userId !== expectedUserId)) {
        redirect("/projects");
    }

    return workspace;
}

// ─── Update workspace file data directly ──────────────────────────────────────

export async function updateWorkspaceFileData(
    workspaceId: string,
    userId: string,
    fileData: FileData
): Promise<void> {
    const { userId: clerkId } = await auth();
    if (!clerkId) return; // Must be authenticated

    if (!workspaceId || !userId) return;

    const validated = WorkspaceFileDataSchema.safeParse(fileData);
    if (!validated.success) {
        console.warn("[updateWorkspaceFileData] Rejected malformed fileData payload:", validated.error.flatten());
        return;
    }

    // Verify the caller owns this workspace via their Clerk ID
    const user = await db.user.findUnique({
        where: { clerkId },
        select: { id: true },
    });
    if (!user || user.id !== userId) return;

    try {
        await db.workspace.update({
            where: { id_userId: { id: workspaceId, userId } },
            data: { fileData: validated.data as never },
        });
        revalidatePath("/projects");
    } catch (e) {
        console.error("Failed to update workspace file data:", e);
    }
}
