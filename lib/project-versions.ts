import "server-only";
import type { Tx } from "@/lib/credits/account";
import type { Prisma } from "@/lib/generated/prisma/client";
import { db } from "@/lib/prisma";
import { deleteUnusedImages } from "@/lib/project-assets";
import { pendingRequestId, pendingRunMarker, RUN_SILENT_MS } from "@/lib/run-state";
import { chatUpTo } from "@/lib/versions";
import { compressWorkspaceFileData, decompressWorkspaceFileData, hydrateWorkspaceMessages } from "@/lib/workspace-persistence";
import type { FileData, SavedVersion } from "@/types/workspace";

/**
 * The versions of a project: V1, V2, V3 in its chat.
 *
 * A finished build stores its version together with its reply. Edits by hand belong to the version they
 * were made on, and are added to it before the next build. Going back to a version deletes everything after it.
 */

/** Someone went back, or built from another tab, while a build was working on the older state. */
export class ProjectChangedError extends Error {
    constructor() {
        super("This project was changed in another tab meanwhile, so this wasn't saved. Your credits were returned. Reload the page to continue.");
        this.name = "ProjectChangedError";
    }
}

/** The versions that can be opened: the newest ones that the owner's plan includes. */
export const savedVersions = (keep: number) =>
    ({
        where: { number: { not: null } },
        orderBy: { number: "desc" },
        take: keep,
        select: { number: true, version: true },
    }) satisfies Prisma.Workspace$snapshotsArgs;

export const asSavedVersions = (rows: { number: number | null; version: number }[]): SavedVersion[] =>
    rows.flatMap(({ number, version }) => (number === null ? [] : [{ number, version }]));

/** Everyone who changes a project's chat or versions waits here for the one before. */
const lockProject = (tx: Tx, workspaceId: string) =>
    tx.$queryRaw`SELECT 1 FROM "Workspace" WHERE "id" = ${workspaceId} FOR UPDATE`;

// ─── Building ────────────────────────────────────────────────────────────────

/**
 * Marks a project as being built, so that nobody can go back to an older version meanwhile.
 * False when the project is no longer what this build has read.
 */
export async function claimProject(options: {
    workspaceId: string;
    userId: string;
    requestId: string;
    version: number;
}): Promise<boolean> {
    const { requestId, workspaceId: id, ...rest } = options;
    const { count } = await db.workspace.updateMany({
        where: { id, ...rest },
        data: { activeRequestId: pendingRunMarker(requestId) },
    });
    return count > 0;
}

/**
 * Refuses a build that was asked for on a page that still shows an older state of the project, before it costs
 * anything. Otherwise it would change code that the person doesn't see.
 */
export async function refuseOutdatedPage(options: {
    userId: string;
    requestId: string;
    /** The save counter that the page knows. Pages loaded before this existed send none. */
    seen: number | undefined;
    current: number | undefined;
}): Promise<Response | null> {
    const { userId, requestId, seen, current } = options;
    if (seen === undefined || current === undefined || seen === current) return null;
    // The same request sent twice: its own result may be what changed the project.
    const known = await db.creditReservation.findUnique({
        where: { userId_requestId: { userId, requestId } },
        select: { id: true },
    });
    if (known) return null;
    const message = "This project was changed in another tab. Reload the page to see the newest version, then send your message again.";
    return Response.json({ code: "PROJECT_CHANGED", message }, { status: 409 });
}

/**
 * The first step of saving a build on an existing project: checks that it still fits, and keeps edits made by
 * hand. "saved" means that an earlier try did reach the database, although its answer got lost.
 */
export async function holdForSaving(
    tx: Tx,
    options: { workspaceId: string; requestId?: string | null; priorMessageCount: number; number: number }
): Promise<"open" | "saved"> {
    const { workspaceId, requestId, priorMessageCount, number } = options;
    await lockProject(tx, workspaceId);
    const project = await tx.workspace.findUnique({
        where: { id: workspaceId },
        select: { version: true, activeRequestId: true, _count: { select: { messageRecords: true } } },
    });
    if (requestId && project?.activeRequestId === requestId) return "saved";
    if (project?._count.messageRecords !== priorMessageCount) throw new ProjectChangedError();
    if (number < 1) return "open";

    const place = { workspaceId_number: { workspaceId, number } };
    const stored = await tx.workspaceSnapshot.findUnique({ where: place, select: { version: true } });
    if (stored && stored.version >= project.version) return "open";
    const current = await tx.workspace.findUnique({ where: { id: workspaceId }, select: { fileData: true, title: true } });
    if (!current?.fileData) return "open";
    const data = { version: project.version, fileDataGzip: compressWorkspaceFileData(current.fileData as unknown as FileData) };
    await tx.workspaceSnapshot.upsert({
        where: place,
        create: { workspaceId, number, source: "edit", title: current.title, ...data },
        update: data,
    });
    return "open";
}

/** Stores the version a build made. Once there are more than `keep`, the oldest ones make room for it. */
export async function storeVersion(
    tx: Tx,
    options: {
        workspaceId: string;
        number: number;
        version: number;
        source: "generate" | "improve";
        summary: string;
        title: string | null;
        fileDataGzip: Uint8Array<ArrayBuffer>;
        keep: number;
    }
): Promise<SavedVersion[]> {
    const { workspaceId, number, keep, summary, ...rest } = options;
    const data = { ...rest, summary: summary.trim().slice(0, 240) };
    await tx.workspaceSnapshot.upsert({
        where: { workspaceId_number: { workspaceId, number } },
        create: { workspaceId, number, ...data },
        update: data,
    });
    const stored = await tx.workspaceSnapshot.findMany({
        where: { workspaceId },
        orderBy: { createdAt: "asc" },
        select: { id: true },
    });
    // Two at most, for this version and its predecessor. A smaller plan never wipes a history in a single save.
    const surplus = stored.slice(0, Math.min(2, Math.max(0, stored.length - keep)));
    if (surplus.length > 0) await tx.workspaceSnapshot.deleteMany({ where: { id: { in: surplus.map(({ id }) => id) } } });
    return listVersions(tx, workspaceId, keep);
}

export const listVersions = async (tx: Tx, workspaceId: string, keep: number) => {
    const { where, ...rest } = savedVersions(keep);
    return asSavedVersions(await tx.workspaceSnapshot.findMany({ where: { workspaceId, ...where }, ...rest }));
};

// ─── Looking and going back ──────────────────────────────────────────────────

/** The stored code of one version, still compressed. Null when it isn't theirs, isn't kept or isn't in their plan. */
export async function readVersion(options: {
    workspaceId: string;
    userId: string;
    number: number;
    keep: number;
}): Promise<Uint8Array<ArrayBuffer> | null> {
    const { workspaceId, userId, number, keep } = options;
    const project = await db.workspace.findUnique({
        where: { id_userId: { id: workspaceId, userId } },
        select: { snapshots: savedVersions(keep) },
    });
    if (!project?.snapshots.some((stored) => stored.number === number)) return null;
    const stored = await db.workspaceSnapshot.findUnique({
        where: { workspaceId_number: { workspaceId, number } },
        select: { fileDataGzip: true },
    });
    return stored?.fileDataGzip ?? null;
}

export type GoBackResult =
    | { ok: true; fileData: FileData; version: number; snapshots: SavedVersion[] }
    | { ok: false; reason: "missing" | "building" | "changed" | "not-kept" | "damaged" };

/** Makes `number` the newest version again. Deletes every later version and the chat below it, all or nothing. */
export async function goBack(options: {
    workspaceId: string;
    userId: string;
    number: number;
    /** The save counter of the page that asks. A page that shows an older state must not delete what it can't see. */
    expectedVersion: number;
    keep: number;
    /** Checks what is about to become the project's code. */
    read: (stored: FileData) => FileData | null;
}): Promise<GoBackResult> {
    const { workspaceId, userId, number, expectedVersion, keep, read } = options;
    const outcome = await db.$transaction(
        async (tx) => {
            await lockProject(tx, workspaceId);
            const project = await tx.workspace.findUnique({
                where: { id_userId: { id: workspaceId, userId } },
                select: {
                    version: true,
                    activeRequestId: true,
                    updatedAt: true,
                    messages: true,
                    messageRecords: { orderBy: { seq: "asc" } },
                    snapshots: savedVersions(keep),
                },
            });
            if (!project) return { ok: false, reason: "missing" } as const;
            if (pendingRequestId(project.activeRequestId) && Date.now() - project.updatedAt.getTime() < RUN_SILENT_MS) {
                return { ok: false, reason: "building" } as const;
            }
            if (project.version !== expectedVersion) return { ok: false, reason: "changed" } as const;

            const chat = hydrateWorkspaceMessages(project.messages, project.messageRecords);
            const kept = chatUpTo(chat, number);
            const stored =
                kept && project.snapshots.some((version) => version.number === number)
                    ? await tx.workspaceSnapshot.findUnique({ where: { workspaceId_number: { workspaceId, number } } })
                    : null;
            if (!kept || !stored) return { ok: false, reason: "not-kept" } as const;
            const fileData = read(decompressWorkspaceFileData(stored.fileDataGzip));
            if (!fileData) return { ok: false, reason: "damaged" } as const;

            const { version } = await tx.workspace.update({
                where: { id: workspaceId },
                data: {
                    fileData: fileData as never,
                    messages: kept as never,
                    messageCount: kept.length,
                    version: { increment: 1 },
                    activeRequestId: null,
                },
                select: { version: true },
            });
            const last = project.messageRecords[kept.length - 1];
            if (last) await tx.workspaceMessage.deleteMany({ where: { workspaceId, seq: { gt: last.seq } } });
            await tx.workspaceSnapshot.deleteMany({
                where: { workspaceId, OR: [{ number: { gt: number } }, { number: null, createdAt: { gt: stored.createdAt } }] },
            });
            // What is stored is exactly what the project holds now.
            await tx.workspaceSnapshot.update({ where: { id: stored.id }, data: { version } });
            return {
                ok: true,
                fileData,
                version,
                snapshots: await listVersions(tx, workspaceId, keep),
                deleted: chat.slice(kept.length),
            } as const;
        },
        { maxWait: 10_000, timeout: 20_000 }
    );
    if (!outcome.ok) return outcome;
    const { deleted, ...result } = outcome;
    await deleteUnusedImages(deleted, userId).catch((err: unknown) => console.warn("[goBack] Images left behind:", err));
    return result;
}
