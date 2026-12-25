/** Small JSON requests: ids, choices and settings. */
export const SMALL_BODY_BYTES = 16 * 1024;

/**
 * Reads a body and stops as soon as it passes the limit, so a huge one never fills this server's memory.
 * Returns null when it is too large. The declared length alone can't be trusted: it may be missing.
 */
export async function readBodyBytes(source: Request | Response, maxBytes: number): Promise<Buffer | null> {
    if (Number(source.headers.get("content-length") ?? 0) > maxBytes) {
        await source.body?.cancel().catch(() => {});
        return null;
    }
    if (!source.body) return Buffer.alloc(0);

    const reader = source.body.getReader();
    const chunks: Uint8Array[] = [];
    let total = 0;
    for (;;) {
        const { done, value } = await reader.read();
        if (done) return Buffer.concat(chunks, total);
        total += value.byteLength;
        if (total > maxBytes) {
            await reader.cancel().catch(() => {});
            return null;
        }
        chunks.push(value);
    }
}

export async function readBodyText(source: Request | Response, maxBytes: number): Promise<string | null> {
    return (await readBodyBytes(source, maxBytes))?.toString("utf8") ?? null;
}

/** Null when the body is too large or is not JSON. For routes that then check its shape. */
export async function readSmallJson(req: Request): Promise<unknown> {
    try {
        const text = await readBodyText(req, SMALL_BODY_BYTES);
        return text ? JSON.parse(text) : null;
    } catch {
        return null;
    }
}
