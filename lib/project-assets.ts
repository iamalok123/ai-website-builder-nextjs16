import "server-only";
import { createClient } from "@supabase/supabase-js";
import { db } from "@/lib/prisma";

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

/** Deletes the images of messages that are gone, except those another project or message still shows. */
export async function deleteUnusedImages(messages: unknown, userId: string): Promise<void> {
    const paths = extractStoragePathsFromMessages(messages, userId);
    await cleanupProjectStorageAssets(await withoutSharedAssets(paths, userId));
}
