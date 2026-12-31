"use server";

import { revalidatePath } from "next/cache";
import { db } from "@/lib/prisma";
import { getIdentity, getViewer, requireViewer } from "@/lib/auth/viewer";
import { SIGNED_OUT } from "@/lib/auth/signed-out";
import { hasFeature, upgradeMessage } from "@/lib/plans/entitlements";
import { allowRequest } from "@/lib/rate-limit";
import { runHub } from "@/lib/run-hub";
import { killE2bSandbox } from "@/lib/e2b";
import type { ProjectSummary } from "@/types/project";
import { createClient } from "@supabase/supabase-js";

/** Copies are free and all projects share one small database. */
const DUPLICATE_LIMIT = [{ max: 20, windowMs: 60 * 60 * 1000 }];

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
    const key = process.env.SUPABASE_SERVICE_ROLE_KEY;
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

/** A duplicated project can show images uploaded in the original, so those files must stay. */
async function withoutSharedAssets(paths: string[], userId: string): Promise<string[]> {
    if (paths.length === 0) return paths;
    const shared = await db.$queryRaw<Array<{ path: string }>>`
        SELECT p.path FROM unnest(${paths}::text[]) AS p(path)
        WHERE EXISTS (
            SELECT 1 FROM "Workspace" w
            WHERE w."userId" = ${userId}
              AND (position(p.path IN w."fileData"::text) > 0 OR position(p.path IN w."messages"::text) > 0)
        )`;
    const keep = new Set(shared.map((row) => row.path));
    return paths.filter((path) => !keep.has(path));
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
            const storagePaths = extractStoragePathsFromMessages(storageSources, userId);
            await cleanupProjectStorageAssets(await withoutSharedAssets(storagePaths, userId));
        }

        revalidatePath("/projects");
        return { success: true };
    } catch (err: unknown) {
        console.error("[deleteProject Error]:", err);
        return { success: false, error: "Couldn't delete the project. Please try again." };
    }
}
