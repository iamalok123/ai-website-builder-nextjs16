import type { RunEvent } from "@/lib/run-hub";

/**
 * Follows one AI run from the browser until it ends. The run lives on the server, so a lost connection
 * only means joining it again where the page left off. The request id makes sending safe to repeat:
 * the server accepts each id once.
 */

export type RunEnd =
    | { type: "done"; event: RunEvent }
    | { type: "error"; message: string }
    /** The result is in the project, this page just didn't see it happen. */
    | { type: "saved"; workspaceId: string }
    /** Its server went away. The credits are back. */
    | { type: "lost" }
    /** It failed or was stopped, here or in another tab. */
    | { type: "ended" }
    /** The server said no before starting: signed out, no credits, too busy. */
    | { type: "refused"; response: Response }
    /** This page stopped watching. */
    | { type: "left" };

interface FollowOptions {
    requestId: string;
    /** Sends the request. Left out when joining a run that is already going. */
    start?: (signal: AbortSignal) => Promise<Response>;
    onEvent: (event: RunEvent) => void;
    onConnection?: (state: "lost" | "back") => void;
    /** How long the run has been going, each time the server says so. */
    onElapsed?: (elapsedMs: number) => void;
    signal: AbortSignal;
    fetcher?: typeof fetch;
    wait?: (ms: number, signal: AbortSignal) => Promise<void>;
}

/** The server sends something every 2.5 seconds, so this much silence means the line is dead. */
const SILENCE_MS = 20_000;
const POLL_MS = 3_000;
const MAX_WAIT_MS = 10_000;
/** Longer than any run can take. */
const GIVE_UP_MS = 15 * 60_000;
/** A server that keeps failing on the request itself won't get better by asking all day. */
const MAX_SENDS = 6;

const runPath = (requestId: string) => `/api/runs/${encodeURIComponent(requestId)}`;

/** Waits, but not longer than until the connection or the page is back. */
function waitForChance(ms: number, signal: AbortSignal): Promise<void> {
    return new Promise((resolve) => {
        const done = () => {
            clearTimeout(timer);
            window.removeEventListener("online", done);
            document.removeEventListener("visibilitychange", onShow);
            signal.removeEventListener("abort", done);
            resolve();
        };
        const onShow = () => document.visibilityState === "visible" && done();
        const timer = setTimeout(done, ms);
        window.addEventListener("online", done);
        document.addEventListener("visibilitychange", onShow);
        signal.addEventListener("abort", done);
    });
}

/** Reads events until the stream ends. Throws when the line goes silent. */
export async function* readEvents(body: ReadableStream<Uint8Array>, silenceMs = SILENCE_MS): AsyncGenerator<RunEvent> {
    const reader = body.getReader();
    const decoder = new TextDecoder();
    let buffer = "";
    try {
        for (;;) {
            let timer: ReturnType<typeof setTimeout> | undefined;
            const silence = new Promise<never>((_, reject) => {
                timer = setTimeout(() => reject(new Error("The connection went silent")), silenceMs);
            });
            const { done, value } = await Promise.race([reader.read(), silence]).finally(() => clearTimeout(timer));
            if (done) return;
            buffer += decoder.decode(value, { stream: true });
            const blocks = buffer.split("\n\n");
            buffer = blocks.pop() ?? "";
            for (const block of blocks) {
                if (!block.startsWith("data: ")) continue;
                try {
                    yield JSON.parse(block.slice(6)) as RunEvent;
                } catch {
                    // One unreadable event is not worth losing the rest.
                }
            }
        }
    } finally {
        void reader.cancel().catch(() => undefined);
    }
}

export async function followRun(options: FollowOptions): Promise<RunEnd> {
    const { requestId, start, onEvent, onConnection, onElapsed, signal, fetcher = fetch, wait = waitForChance } = options;
    const giveUpAt = Date.now() + GIVE_UP_MS;
    let shouldSend = Boolean(start);
    let sends = 0;
    let lastSeq = 0;
    let failures = 0;
    let isLost = false;
    let unknowns = 0;

    const lost = () => {
        if (!isLost) onConnection?.("lost");
        isLost = true;
    };
    const reportElapsed = (value: string | number | null | undefined) => {
        const elapsedMs = Number(value ?? NaN);
        if (elapsedMs >= 0) onElapsed?.(elapsedMs);
    };
    const back = () => {
        if (isLost) onConnection?.("back");
        isLost = false;
        failures = 0;
    };

    while (!signal.aborted && Date.now() < giveUpAt) {
        const isSending = shouldSend;
        // Sent or not, the next question is what became of it.
        shouldSend = false;
        try {
            if (isSending) sends++;
            const response = isSending
                ? await start!(signal)
                : await fetcher(`${runPath(requestId)}?after=${lastSeq}`, { cache: "no-store", signal });

            reportElapsed(response.headers.get("x-run-elapsed-ms"));
            if (response.ok && response.body && response.headers.get("content-type")?.includes("text/event-stream")) {
                for await (const event of readEvents(response.body)) {
                    back();
                    if (typeof event.seq === "number") lastSeq = event.seq;
                    if (event.type === "done") return { type: "done", event };
                    if (event.type === "error") return { type: "error", message: String(event.message ?? "") };
                    if (event.type === "stopped") return { type: "ended" };
                    onEvent(event);
                }
                lost();
            } else if (isSending) {
                const isRepeat = response.status === 409 && (await response.clone().json().catch(() => null))?.code === "DUPLICATE_REQUEST";
                if (!isRepeat) {
                    if (response.status < 500 || sends >= MAX_SENDS) return { type: "refused", response };
                    lost();
                } else {
                    continue;
                }
            } else if (response.status === 401) {
                return { type: "refused", response };
            } else {
                const outcome = (await response.json().catch(() => null)) as { status?: string; workspaceId?: string; elapsedMs?: number } | null;
                if (outcome?.status === "saved" && outcome.workspaceId) return { type: "saved", workspaceId: outcome.workspaceId };
                if (outcome?.status === "lost") return { type: "lost" };
                if (outcome?.status === "ended") return { type: "ended" };
                if (outcome?.status === "unknown") {
                    // It never arrived. Without the request itself there is nothing to send again.
                    if (!start) {
                        // Reloaded so quickly that the request may still be on its way.
                        if (++unknowns > 4) return { type: "ended" };
                        await wait(2_000, signal);
                        continue;
                    }
                    if (sends < MAX_SENDS) shouldSend = true;
                    else return { type: "error", message: "Zephyre can't be reached right now. Please try again in a minute." };
                } else if (outcome?.status === "running") {
                    back();
                    reportElapsed(outcome.elapsedMs);
                    await wait(POLL_MS, signal);
                    continue;
                }
                if (!shouldSend) lost();
            }
        } catch {
            if (signal.aborted) break;
            lost();
        }
        if (signal.aborted) break;
        // The first try to get back is immediate.
        await wait(Math.min(failures === 0 ? 300 : 1_000 * 2 ** (failures - 1), MAX_WAIT_MS), signal);
        failures++;
    }
    return signal.aborted ? { type: "left" } : { type: "error", message: "We couldn't reach your build. Reload the page to see how it ended." };
}

/** Presses Stop on the server. Tries a few times, because a build nobody stopped is paid for. */
export async function stopRun(requestId: string, fetcher: typeof fetch = fetch): Promise<boolean> {
    for (let attempt = 0; attempt < 4; attempt++) {
        if (attempt > 0) await new Promise((resolve) => setTimeout(resolve, 1_000 * attempt));
        try {
            if ((await fetcher(runPath(requestId), { method: "DELETE", keepalive: true })).ok) return true;
        } catch {
            // Offline or restarting.
        }
    }
    return false;
}

// ─── What this tab remembers about its run, for the moments before the project itself knows ──────────

const KEY = "zephyre_active_run";
export const PENDING_PROJECT_KEY = "zephyre_pending_project";

export interface RememberedRun {
    requestId: string;
    workspaceId: string | null;
    text: string;
}

export function rememberRun(run: RememberedRun): void {
    try {
        sessionStorage.setItem(KEY, JSON.stringify(run));
    } catch {}
}

export function rememberedRun(workspaceId: string): RememberedRun | null {
    try {
        const run = JSON.parse(sessionStorage.getItem(KEY) ?? "null") as RememberedRun | null;
        return run?.requestId && run.workspaceId === workspaceId ? run : null;
    } catch {
        return null;
    }
}

export function forgetRun(): void {
    try {
        sessionStorage.removeItem(KEY);
        sessionStorage.removeItem(PENDING_PROJECT_KEY);
    } catch {}
}
