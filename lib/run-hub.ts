/**
 * Keeps every AI run alive on the server, whatever happens to the page that started it.
 *
 * A run belongs to this hub, not to a request. Pages only watch: closing one, refreshing it or losing
 * the connection never ends a run, and a page that comes back gets everything it missed. Only `stop`
 * ends a run early.
 */

/** How long the run has been going when a page starts watching. A duration, because the clocks of two computers differ. */
export const ELAPSED_HEADER = "X-Run-Elapsed-Ms";

export interface RunEvent {
    type: string;
    [key: string]: unknown;
}

interface LoggedEvent {
    seq: number;
    type: string;
    text: string;
}

/** After these nothing else follows, and they hold everything a late page needs. */
const LAST_EVENTS = new Set(["done", "error", "stopped"]);
const PING_MS = 2_500;
/** A finished build holds the whole project. After this, pages read it from the database. */
const KEEP_FINISHED_MS = 60_000;
/** A Stop can overtake the request it is about. */
const EARLY_STOP_MS = 2 * 60_000;
const MAX_EARLY_STOPS = 1_000;
const MAX_WATCHERS = 8;
/** A page that reads this far behind is cut off. It reconnects and continues where it was. */
const MAX_UNREAD_BYTES = 8 * 1024 * 1024;

const encoder = new TextEncoder();
const PING = encoder.encode(": keepalive\n\n");
const STREAM_HEADERS = {
    "Content-Type": "text/event-stream; charset=utf-8",
    "Cache-Control": "no-cache, no-transform",
    Connection: "keep-alive",
    "X-Accel-Buffering": "no",
    "X-Content-Type-Options": "nosniff",
};

export class Run {
    readonly userId: string;
    readonly requestId: string;
    workspaceId: string | null;
    /** Settles when the run has saved or returned its credits. Never rejects. */
    finished: Promise<void> = Promise.resolve();

    private readonly controller = new AbortController();
    private readonly watchers = new Set<ReadableStreamDefaultController<Uint8Array>>();
    private log: LoggedEvent[] = [];
    private seq = 0;
    private hasEnded = false;
    private readonly startedAt = Date.now();

    constructor(options: { userId: string; requestId: string; workspaceId: string | null }) {
        this.userId = options.userId;
        this.requestId = options.requestId;
        this.workspaceId = options.workspaceId;
    }

    /** Aborted by Stop, by deleting the project and by the time limit. */
    get signal(): AbortSignal {
        return this.controller.signal;
    }

    abort(): void {
        this.controller.abort();
    }

    readonly send = (event: RunEvent): void => {
        if (this.hasEnded || LAST_EVENTS.has(this.log.at(-1)?.type ?? "")) return;
        const seq = ++this.seq;
        // The number travels inside the message, where pages loaded before this existed ignore it.
        const entry = { seq, type: event.type, text: `data: ${JSON.stringify({ ...event, seq })}\n\n` };
        if (LAST_EVENTS.has(event.type)) this.log = [];
        // Each thought repeats the ones before it, so only the newest is worth keeping.
        else if (event.type === "thought" && this.log.at(-1)?.type === "thought") this.log.pop();
        this.log.push(entry);
        const bytes = encode(entry);
        for (const watcher of this.watchers) this.push(watcher, bytes);
    };

    /** Everything after event number `after`, then what happens next. */
    watch(after = 0): Response {
        let self: ReadableStreamDefaultController<Uint8Array>;
        const stream = new ReadableStream<Uint8Array>(
            {
                start: (watcher) => {
                    self = watcher;
                    for (const entry of this.log) if (entry.seq > after) watcher.enqueue(encode(entry));
                    if (this.hasEnded) return watcher.close();
                    if (this.watchers.size >= MAX_WATCHERS) this.drop([...this.watchers][0]);
                    this.watchers.add(watcher);
                },
                cancel: () => void this.watchers.delete(self),
            },
            new ByteLengthQueuingStrategy({ highWaterMark: 0 })
        );
        return new Response(stream, { headers: { ...STREAM_HEADERS, [ELAPSED_HEADER]: String(Date.now() - this.startedAt) } });
    }

    ping(): void {
        for (const watcher of this.watchers) this.push(watcher, PING);
    }

    end(): void {
        this.hasEnded = true;
        for (const watcher of this.watchers) this.drop(watcher);
    }

    private push(watcher: ReadableStreamDefaultController<Uint8Array>, bytes: Uint8Array): void {
        try {
            if ((watcher.desiredSize ?? 0) < -MAX_UNREAD_BYTES) return this.drop(watcher);
            watcher.enqueue(bytes);
        } catch {
            this.watchers.delete(watcher);
        }
    }

    private drop(watcher: ReadableStreamDefaultController<Uint8Array>): void {
        this.watchers.delete(watcher);
        try {
            watcher.close();
        } catch {
            // The page left at the same moment.
        }
    }
}

const encode = (entry: LoggedEvent) => encoder.encode(entry.text);
/** The browser picks the request id, so it only means something together with its owner. */
const keyOf = (userId: string, requestId: string) => `${userId}:${requestId}`;

export class RunHub {
    private readonly runs = new Map<string, Run>();
    private readonly earlyStops = new Map<string, number>();

    start(options: { userId: string; requestId: string; workspaceId: string | null }, work: (run: Run) => Promise<void>): Run {
        const key = keyOf(options.userId, options.requestId);
        const run = new Run(options);
        this.runs.set(key, run);
        if ((this.earlyStops.get(key) ?? 0) > Date.now()) run.abort();
        this.earlyStops.delete(key);

        const pings = setInterval(() => run.ping(), PING_MS);
        run.finished = work(run)
            .catch((err: unknown) => console.error("[run] ended unexpectedly:", err))
            .finally(() => {
                clearInterval(pings);
                // Without a result or an error. Other open pages must not wait for one.
                run.send({ type: "stopped" });
                run.end();
                setTimeout(() => {
                    if (this.runs.get(key) === run) this.runs.delete(key);
                }, KEEP_FINISHED_MS).unref?.();
            });
        return run;
    }

    find(userId: string, requestId: string): Run | undefined {
        return this.runs.get(keyOf(userId, requestId));
    }

    /** Resolves once the run has returned its credits. False when this server doesn't have the run. */
    async stop(userId: string, requestId: string): Promise<boolean> {
        const key = keyOf(userId, requestId);
        const run = this.runs.get(key);
        if (!run) {
            this.earlyStops.set(key, Date.now() + EARLY_STOP_MS);
            if (this.earlyStops.size > MAX_EARLY_STOPS) this.earlyStops.delete(this.earlyStops.keys().next().value!);
            return false;
        }
        run.abort();
        await run.finished;
        return true;
    }

    async stopProject(userId: string, workspaceId: string): Promise<void> {
        const active = [...this.runs.values()].filter((run) => run.userId === userId && run.workspaceId === workspaceId);
        await Promise.all(active.map((run) => this.stop(userId, run.requestId)));
    }
}

const globalForHub = globalThis as unknown as { zephyreRunHub?: RunHub };
/** Shared by every route in this process. */
export const runHub = (globalForHub.zephyreRunHub ??= new RunHub());
