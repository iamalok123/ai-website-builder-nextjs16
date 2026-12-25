import { gzipSync, gunzipSync } from "node:zlib";
import { db } from "@/lib/prisma";
import type { AttachedFile, FileData, Message, WorkspaceSnapshotSummary } from "@/types/workspace";
import type { Tx } from "@/lib/credits/account";

export interface StoredWorkspaceMessageRow {
    role: string;
    content: string;
    displayContent?: string | null;
    imageUrl?: string | null;
    attachedFiles?: unknown;
    agentProcess?: unknown;
}

/**
 * Compresses workspace `FileData` using standard gzip to minimize PostgreSQL Bytea storage.
 */
export function compressWorkspaceFileData(fileData: FileData): Uint8Array<ArrayBuffer> {
    const jsonBuffer = Buffer.from(JSON.stringify(fileData), "utf8");
    const zipped = gzipSync(jsonBuffer, { level: 6 });
    const ab = new ArrayBuffer(zipped.byteLength);
    new Uint8Array(ab).set(zipped);
    return new Uint8Array(ab);
}

/**
 * Decompresses gzip-compressed `FileData` bytes back into a validated workspace file map.
 */
export function decompressWorkspaceFileData(compressed: Uint8Array | Buffer): FileData {
    const json = gunzipSync(Buffer.from(compressed)).toString("utf8");
    const parsed = JSON.parse(json) as Partial<FileData>;
    return {
        files: parsed?.files && typeof parsed.files === "object" ? parsed.files : {},
        dependencies:
            parsed?.dependencies && typeof parsed.dependencies === "object"
                ? parsed.dependencies
                : {},
        ...(typeof parsed?.title === "string" ? { title: parsed.title } : {}),
    };
}

/**
 * Reconstructs ordered chat history from normalized `WorkspaceMessage` rows,
 * transparently falling back to legacy `Workspace.messages` JSON arrays.
 */
export function hydrateWorkspaceMessages(
    legacyMessages: unknown,
    messageRecords?: StoredWorkspaceMessageRow[] | null
): Message[] {
    if (Array.isArray(messageRecords) && messageRecords.length > 0) {
        const legacyArr = Array.isArray(legacyMessages)
            ? (legacyMessages as Array<Partial<Message> | null | undefined>)
            : [];
        return messageRecords.map((rec, idx) => {
            const legacyMatch = legacyArr[idx];
            const role: "user" | "assistant" = rec.role === "assistant" ? "assistant" : "user";
            const storedProcess =
                rec.agentProcess && typeof rec.agentProcess === "object"
                    ? (rec.agentProcess as Message["agentProcess"])
                    : undefined;
            const legacyProcess =
                !storedProcess &&
                legacyMatch &&
                typeof legacyMatch === "object" &&
                legacyMatch.role === role &&
                legacyMatch.agentProcess
                    ? legacyMatch.agentProcess
                    : undefined;
            const resolvedProcess = storedProcess ?? legacyProcess;
            return {
                role,
                content: rec.content,
                ...(rec.displayContent ? { displayContent: rec.displayContent } : {}),
                ...(rec.imageUrl ? { imageUrl: rec.imageUrl } : {}),
                ...(Array.isArray(rec.attachedFiles) && rec.attachedFiles.length > 0
                    ? { attachedFiles: rec.attachedFiles as AttachedFile[] }
                    : {}),
                ...(resolvedProcess ? { agentProcess: resolvedProcess } : {}),
            };
        });
    }

    if (!Array.isArray(legacyMessages)) return [];
    return legacyMessages.filter(
        (m): m is Message =>
            typeof m === "object" &&
            m !== null &&
            "role" in m &&
            "content" in m &&
            typeof (m as { content?: unknown }).content === "string"
    );
}

/**
 * Idempotently appends new normalized `WorkspaceMessage` rows without rewriting earlier turns.
 */
export async function syncWorkspaceMessages(
    workspaceId: string,
    messages: Message[],
    startSeq = 0,
    client: Pick<Tx, "workspaceMessage"> = db
): Promise<void> {
    const messageDelegate = (client as unknown as {
        workspaceMessage?: {
            createMany: (args: { data: unknown[]; skipDuplicates?: boolean }) => Promise<unknown>;
        };
    }).workspaceMessage;

    if (!messageDelegate || messages.length === 0) return;

    const fromIdx = Math.max(0, Math.min(startSeq, messages.length));
    const rows = messages.slice(fromIdx).map((msg, offset) => ({
        workspaceId,
        seq: fromIdx + offset,
        role: msg.role,
        content: msg.content,
        displayContent: msg.displayContent ?? null,
        imageUrl: msg.imageUrl ?? null,
        attachedFiles:
            msg.attachedFiles && msg.attachedFiles.length > 0
                ? (msg.attachedFiles as unknown)
                : undefined,
        agentProcess: msg.agentProcess ? (msg.agentProcess as unknown) : undefined,
    }));

    if (rows.length === 0) return;

    await messageDelegate.createMany({
        data: rows,
        skipDuplicates: true,
    });
}

/**
 * Hand edits are saved without a restore point. Call this before something replaces the code, so work
 * written by hand, also in another tab while a build ran, can still be brought back.
 */
export async function keepCurrentVersion(workspaceId: string, userId: string, keep: number): Promise<void> {
    try {
        const current = await db.workspace.findUnique({
            where: { id_userId: { id: workspaceId, userId } },
            select: {
                version: true,
                title: true,
                fileData: true,
                snapshots: { orderBy: { version: "desc" }, take: 1, select: { version: true } },
            },
        });
        if (!current?.fileData || (current.snapshots?.[0]?.version ?? 0) >= current.version) return;
        await createPrunedWorkspaceSnapshot({
            workspaceId,
            version: current.version,
            source: "edit",
            summary: "Your project before the next change",
            title: current.title,
            fileData: current.fileData as unknown as FileData,
            keep,
        });
    } catch (err) {
        // A missing restore point must not stop the save it comes before.
        console.error("[keepCurrentVersion] failed:", err);
    }
}

/**
 * Saves a restore point. Once a project has more than `keep`, each save removes the
 * oldest one, so the count stops growing. A smaller plan never wipes history at once.
 */
export async function createPrunedWorkspaceSnapshot(params: {
    workspaceId: string;
    version: number;
    source: "generate" | "improve" | "revert" | "edit";
    summary: string;
    title?: string | null;
    fileData: FileData;
    /** How many versions the owner's plan includes. */
    keep: number;
}): Promise<WorkspaceSnapshotSummary[]> {
    const snapshotDelegate = (db as unknown as {
        workspaceSnapshot?: {
            create: (args: unknown) => Promise<WorkspaceSnapshotSummary>;
            findMany: (args: unknown) => Promise<WorkspaceSnapshotSummary[]>;
            deleteMany: (args: unknown) => Promise<unknown>;
        };
    }).workspaceSnapshot;

    if (!snapshotDelegate) return [];

    await snapshotDelegate.create({
        data: {
            workspaceId: params.workspaceId,
            version: params.version,
            source: params.source,
            summary: params.summary.trim().slice(0, 240),
            title: params.title ?? params.fileData.title ?? null,
            fileDataGzip: compressWorkspaceFileData(params.fileData),
        },
        select: { id: true },
    });

    const ordered = await snapshotDelegate.findMany({
        where: { workspaceId: params.workspaceId },
        orderBy: [{ createdAt: "desc" }, { version: "desc" }],
        select: {
            id: true,
            version: true,
            source: true,
            summary: true,
            title: true,
            createdAt: true,
        },
    });

    if (ordered.length > params.keep) {
        await snapshotDelegate.deleteMany({ where: { id: ordered[ordered.length - 1].id } });
    }

    return ordered.slice(0, params.keep);
}
