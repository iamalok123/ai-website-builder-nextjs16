"use server";

import { auth } from "@clerk/nextjs/server";
import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { db } from "@/lib/prisma";
import { checkUser } from "@/lib/checkUser";
import { killE2bSandbox } from "@/lib/e2b";
import type { ProjectSummary } from "@/types/project";
import { createClient } from "@supabase/supabase-js";

const SUPABASE_BUCKET = "workspace-images";

function extractStoragePathsFromMessages(messages: unknown, userId: string): string[] {
    const supabaseUrl = process.env.NEXT_PUBLIC_SUPABASE_URL;
    if (!supabaseUrl || !Array.isArray(messages)) return [];

    const prefix = `${supabaseUrl.replace(/\/+$/, "")}/storage/v1/object/public/${SUPABASE_BUCKET}/`;
    const paths = new Set<string>();

    for (const msg of messages) {
        if (!msg || typeof msg !== "object") continue;
        const m = msg as { imageUrl?: unknown; attachedFiles?: unknown };
        const urls: string[] = [];
        if (typeof m.imageUrl === "string") urls.push(m.imageUrl);
        if (Array.isArray(m.attachedFiles)) {
            for (const f of m.attachedFiles) {
                if (f && typeof f === "object" && typeof (f as { url?: unknown }).url === "string") {
                    urls.push((f as { url: string }).url);
                }
            }
        }
        for (const rawUrl of urls) {
            if (rawUrl.startsWith(prefix)) {
                const objectPath = decodeURIComponent(rawUrl.slice(prefix.length).split("?")[0] || "");
                if (objectPath.startsWith(`${userId}/`)) {
                    paths.add(objectPath);
                }
            }
        }
    }

    return Array.from(paths);
}

async function cleanupProjectStorageAssets(paths: string[]): Promise<void> {
    if (paths.length === 0) return;
    const url = process.env.NEXT_PUBLIC_SUPABASE_URL;
    const key = process.env.SUPABASE_SERVICE_ROLE_KEY || process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY;
    if (!url || !key) return;

    try {
        const client = createClient(url, key);
        await client.storage.from(SUPABASE_BUCKET).remove(paths);
    } catch {
        // Best-effort storage hygiene; never fail workspace deletion
    }
}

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
    const { userId: clerkId } = await auth();
    if (!clerkId) redirect("/");

    let userWithWorkspaces = await db.user.findUnique({
        where: { clerkId },
        select: {
            workspaces: {
                select: WORKSPACE_SUMMARY_SELECT,
                orderBy: { updatedAt: "desc" },
            },
        },
    });

    if (!userWithWorkspaces) {
        // User record may not exist yet in DB; auto-provision
        await checkUser();
        userWithWorkspaces = await db.user.findUnique({
            where: { clerkId },
            select: {
                workspaces: {
                    select: WORKSPACE_SUMMARY_SELECT,
                    orderBy: { updatedAt: "desc" },
                },
            },
        });
    }

    // Return empty array if user has no workspaces (renders EmptyState component cleanly)
    if (!userWithWorkspaces?.workspaces) return [];

    return userWithWorkspaces.workspaces.map((w) => ({
        id: w.id,
        title: w.title,
        firstPrompt: w.firstPrompt,
        createdAt: w.createdAt,
        updatedAt: w.updatedAt,
        messageCount: w.messageCount,
    }));
}

// ─── Delete a workspace ───────────────────────────────────────────────────────

export async function deleteProject(workspaceId: string): Promise<{ success: boolean; error?: string }> {
    try {
        const { userId: clerkId } = await auth();
        if (!clerkId) {
            return { success: false, error: "Unauthorized" };
        }

        let user = await db.user.findUnique({
            where: { clerkId },
            select: { id: true },
        });
        if (!user) {
            const synced = await checkUser();
            if (synced) user = { id: synced.id };
        }
        if (!user) {
            return { success: false, error: "User account not found" };
        }

        const workspace = await db.workspace.findFirst({
            where: { id: workspaceId, userId: user.id },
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
            where: { id: workspaceId, userId: user.id },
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
            const storagePaths = extractStoragePathsFromMessages(storageSources, user.id);
            await cleanupProjectStorageAssets(storagePaths);
        }

        revalidatePath("/projects");
        return { success: true };
    } catch (err: unknown) {
        console.error("[deleteProject Error]:", err);
        const msg = err instanceof Error ? err.message : "Failed to delete project";
        return { success: false, error: msg };
    }
}
