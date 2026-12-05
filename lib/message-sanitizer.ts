import type { AttachedFile, Message } from "@/types/workspace";

/**
 * Strips heavy inline base64 payloads from attachment references so PostgreSQL
 * `Workspace.messages` and follow-up request bodies never hit multi-MB JSON limits.
 */
export function sanitizeAttachedFiles(
    files: AttachedFile[] | undefined,
    options: { dropAllBase64?: boolean } = {}
): AttachedFile[] | undefined {
    if (!Array.isArray(files) || files.length === 0) return files;
    return files.map((file) => {
        if (options.dropAllBase64 || file.url) {
            return {
                name: file.name,
                type: file.type,
                size: file.size,
                ...(file.url ? { url: file.url } : {}),
                ...(file.content !== undefined ? { content: file.content } : {}),
            };
        }
        return file;
    });
}

/**
 * Produces a lightweight copy of chat messages safe for PostgreSQL storage:
 * binary base64 blobs are stripped once generation finishes, leaving text and URLs intact.
 */
export function sanitizeMessagesForPersistence(messages: Message[]): Message[] {
    return messages.map((msg) => {
        if (!msg.attachedFiles || msg.attachedFiles.length === 0) {
            return msg;
        }
        return {
            ...msg,
            attachedFiles: sanitizeAttachedFiles(msg.attachedFiles, { dropAllBase64: true }),
        };
    });
}

/**
 * Computes denormalized project list metadata so `/projects` never loads full JSONB history.
 */
export function extractWorkspaceMessageMeta(messages: Message[]): {
    firstPrompt: string | null;
    messageCount: number;
} {
    const firstUserMsg = messages.find(
        (m) => m.role === "user" && typeof m.content === "string" && m.content.trim().length > 0
    );
    return {
        firstPrompt: firstUserMsg ? firstUserMsg.content.slice(0, 120) : null,
        messageCount: messages.length,
    };
}
