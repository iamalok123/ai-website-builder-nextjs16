/**
 * Limits how many AI runs the server works on at once and decides who goes next.
 * It protects the small server's memory and Gemini's per-minute limits, and it is
 * what "priority builds" means: higher plans leave the queue first.
 */

export interface RunSlot {
    release: () => void;
}

interface Waiter {
    priority: number;
    queuedAt: number;
    grant: () => void;
}

export class QueueTimeoutError extends Error {
    constructor() {
        super("Every build slot is busy right now. Your credits were returned. Please try again in a minute.");
        this.name = "QueueTimeoutError";
    }
}

/** Each full interval of waiting is worth one plan level, so nobody waits forever. */
const AGING_MS = 30_000;

export class RunQueue {
    private active = 0;
    private waiting: Waiter[] = [];

    constructor(private readonly maxActive: number) {}

    get waitingCount(): number {
        return this.waiting.length;
    }

    async acquire(options: {
        priority: number;
        signal?: AbortSignal;
        timeoutMs?: number;
        onWait?: () => void;
    }): Promise<RunSlot> {
        const { priority, signal, timeoutMs = 120_000, onWait } = options;
        signal?.throwIfAborted();
        if (this.active < this.maxActive) {
            this.active++;
            return this.createSlot();
        }

        onWait?.();
        return new Promise<RunSlot>((resolve, reject) => {
            const settle = () => {
                clearTimeout(timer);
                signal?.removeEventListener("abort", onAbort);
            };
            const waiter: Waiter = {
                priority,
                queuedAt: Date.now(),
                grant: () => {
                    settle();
                    resolve(this.createSlot());
                },
            };
            const leave = (reason: unknown) => {
                settle();
                this.waiting = this.waiting.filter((w) => w !== waiter);
                reject(reason);
            };
            const onAbort = () => leave(signal?.reason ?? new Error("Request aborted"));
            const timer = setTimeout(() => leave(new QueueTimeoutError()), timeoutMs);
            signal?.addEventListener("abort", onAbort, { once: true });
            this.waiting.push(waiter);
        });
    }

    private createSlot(): RunSlot {
        let released = false;
        return {
            release: () => {
                if (released) return;
                released = true;
                const next = this.takeNext();
                // The slot passes straight to the next run, so `active` does not change.
                if (next) next.grant();
                else this.active--;
            },
        };
    }

    private takeNext(): Waiter | undefined {
        if (this.waiting.length === 0) return undefined;
        const now = Date.now();
        const score = (w: Waiter) => w.priority + Math.floor((now - w.queuedAt) / AGING_MS);
        const best = this.waiting.reduce((a, b) => (score(b) > score(a) ? b : a));
        this.waiting = this.waiting.filter((w) => w !== best);
        return best;
    }
}

const configured = Number(process.env.MAX_CONCURRENT_BUILDS);
export const DEFAULT_MAX_CONCURRENT_BUILDS = 4;

const globalForQueue = globalThis as unknown as { zephyreRunQueue?: RunQueue };
/** Shared by every route in this process. */
export const runQueue = (globalForQueue.zephyreRunQueue ??= new RunQueue(
    Number.isInteger(configured) && configured > 0 ? configured : DEFAULT_MAX_CONCURRENT_BUILDS
));
