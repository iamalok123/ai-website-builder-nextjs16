import { randomUUID } from "node:crypto";
import { createClient } from "@supabase/supabase-js";
import { z } from "zod";
import { getViewer, unauthorized } from "@/lib/auth/viewer";
import { MAX_FILE_SIZE_BYTES } from "@/lib/file-attachments";
import { denyWithoutFeature } from "@/lib/plans/guard";
import { db } from "@/lib/prisma";

export const runtime = "nodejs";

const BUCKET = "workspace-images";
const EXTENSION_BY_TYPE: Record<string, string> = {
    "image/png": "png",
    "image/jpeg": "jpg",
    "image/webp": "webp",
    "image/gif": "gif",
    "image/svg+xml": "svg",
    "application/pdf": "pdf",
};

const Body = z.object({
    type: z.string().refine((t) => t in EXTENSION_BY_TYPE),
    size: z.number().int().positive().max(MAX_FILE_SIZE_BYTES),
    workspaceId: z.string().max(128).nullish(),
});

const HOUR_MS = 60 * 60 * 1000;
const MAX_UPLOADS_PER_HOUR = 60;
const recentUploads = new Map<string, number[]>();

function underHourlyLimit(userId: string, now = Date.now()): boolean {
    const recent = (recentUploads.get(userId) ?? []).filter((t) => t > now - HOUR_MS);
    if (recent.length >= MAX_UPLOADS_PER_HOUR) return false;
    if (recentUploads.size > 2_000) recentUploads.clear();
    recentUploads.set(userId, [...recent, now]);
    return true;
}

/**
 * Gives permission to upload one file to one address in the user's own folder. The file
 * goes straight to storage, so it never passes through this small server.
 */
export async function POST(req: Request) {
    const viewer = await getViewer();
    if (!viewer) return unauthorized();
    const denied = denyWithoutFeature(viewer.plan, "image_uploads");
    if (denied) return denied;

    const body = Body.safeParse(await req.json().catch(() => null));
    if (!body.success) return Response.json({ message: "This file can't be uploaded." }, { status: 400 });
    if (!underHourlyLimit(viewer.userId)) {
        return Response.json({ message: "Too many uploads. Please wait a while." }, { status: 429 });
    }

    const url = process.env.NEXT_PUBLIC_SUPABASE_URL;
    const key = process.env.SUPABASE_SERVICE_ROLE_KEY;
    if (!url || !key) return Response.json({ message: "Uploads aren't available right now." }, { status: 503 });

    const { type, workspaceId } = body.data;
    const owned =
        workspaceId &&
        (await db.workspace.findFirst({ where: { id: workspaceId, userId: viewer.userId }, select: { id: true } }));
    const path = `${viewer.userId}/${owned ? owned.id : "home"}/${randomUUID()}.${EXTENSION_BY_TYPE[type]}`;

    const storage = createClient(url, key, { auth: { persistSession: false } }).storage.from(BUCKET);
    const { data, error } = await storage.createSignedUploadUrl(path);
    if (error || !data) {
        console.error("[uploads] Could not create an upload address:", error?.message);
        return Response.json({ message: "Uploads aren't available right now." }, { status: 503 });
    }
    return Response.json({ uploadUrl: data.signedUrl, publicUrl: storage.getPublicUrl(path).data.publicUrl });
}
