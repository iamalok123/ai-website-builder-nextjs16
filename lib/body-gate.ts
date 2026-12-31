/**
 * Requests that carry a whole project can be megabytes, and this small server has little memory.
 * So only a few are read at the same time. Everything else is not affected.
 */

const LARGE_BYTES = 256 * 1024;
const MAX_LARGE_PER_PERSON = 2;
const MAX_LARGE_AT_ONCE = 6;
/** Someone sending very slowly must not keep a place forever. */
const MAX_READ_MS = 60_000;

const reading = new Map<string, number>();
let total = 0;

const isLarge = (req: Request) => {
    const declared = req.headers.get("content-length");
    // Without a declared length it could be any size.
    return declared === null ? req.body !== null : Number(declared) > LARGE_BYTES;
};

const refuse = (status: number, message: string) =>
    // Some callers show `message`, others `error`.
    Response.json({ message, error: message }, { status, headers: { "Retry-After": "2" } });

/** Runs `read` when there is room for this request's body. */
export async function withBodyRoom<T>(
    req: Request,
    userId: string,
    read: () => Promise<T>
): Promise<{ ok: true; value: T } | { ok: false; response: Response }> {
    if (!isLarge(req)) return { ok: true, value: await read() };

    const mine = reading.get(userId) ?? 0;
    if (mine >= MAX_LARGE_PER_PERSON || total >= MAX_LARGE_AT_ONCE) {
        return { ok: false, response: refuse(429, "Too many requests at once. Please wait a moment.") };
    }
    reading.set(userId, mine + 1);
    total++;
    let timer: ReturnType<typeof setTimeout> | undefined;
    try {
        const tooSlow = new Promise<null>((resolve) => {
            timer = setTimeout(() => resolve(null), MAX_READ_MS);
        });
        const value = await Promise.race([read().then((v) => ({ v })), tooSlow]);
        return value ? { ok: true, value: value.v } : { ok: false, response: refuse(408, "This took too long to arrive. Please try again.") };
    } finally {
        clearTimeout(timer);
        total--;
        const left = (reading.get(userId) ?? 1) - 1;
        if (left > 0) reading.set(userId, left);
        else reading.delete(userId);
    }
}
