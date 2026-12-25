import { inngest } from "@/lib/inngest/client";
import { pruneStaleSandboxes } from "@/lib/e2b-client";
import { reconcileBilling } from "@/lib/billing/reconcile";
import { reconcileStaleRuns } from "@/lib/run-reconcile";

/**
 * Records one finished generation. The run itself (with its event payload) is
 * the monitoring record in the Inngest dashboard; the step flags slow stages so
 * they are easy to filter on.
 */
export const recordGeneration = inngest.createFunction(
    {
        id: "record-generation",
        name: "Record generation metrics",
        triggers: [{ event: "zephyre/generation.finished" }],
        retries: 0,
    },
    async ({ event, step }) => {
        const data = event.data as {
            outcome: string;
            durationMs: number;
            stages?: Record<string, number>;
            modelUsed?: string;
        };
        return step.run("summarize", () => {
            const stages = data.stages ?? {};
            const slowest = Object.entries(stages).sort((a, b) => b[1] - a[1])[0];
            return {
                outcome: data.outcome,
                durationMs: data.durationMs,
                modelUsed: data.modelUsed ?? null,
                slowestStage: slowest ? { name: slowest[0], ms: slowest[1] } : null,
                slow: data.durationMs > 60_000,
            };
        });
    }
);

/** Mirrors sandbox boot timings into the dashboard. */
export const recordSandboxStart = inngest.createFunction(
    {
        id: "record-sandbox-start",
        name: "Record sandbox start metrics",
        triggers: [{ event: "zephyre/sandbox.started" }],
        retries: 0,
    },
    async ({ event }) => {
        const data = event.data as { timings: Record<string, number>; reusedWarm: boolean };
        const totalMs = Object.values(data.timings ?? {}).reduce((sum, ms) => sum + ms, 0);
        return { totalMs, reusedWarm: data.reusedWarm, timings: data.timings };
    }
);

/** Mirrors browser-side timing marks (submit → first event → done → preview). */
export const recordClientTiming = inngest.createFunction(
    {
        id: "record-client-timing",
        name: "Record client timing",
        triggers: [{ event: "zephyre/client.timing" }],
        retries: 0,
    },
    async ({ event }) => event.data
);

/**
 * Keeps the Render Free instance awake. Inngest invoking this function is
 * itself an inbound HTTP request to /api/inngest, which resets Render's
 * 15-minute idle timer. Runs every 14 minutes (~3.1k executions/month).
 *
 * The same run refunds generations whose server process died mid-run (their
 * pending marker is older than 15 minutes), so no extra executions are spent.
 */
export const keepAlive = inngest.createFunction(
    {
        id: "keep-alive",
        name: "Keep Render instance awake",
        triggers: [{ cron: "*/14 * * * *" }],
        retries: 0,
    },
    async () => {
        let staleRuns: { scanned: number; refunded: number } | { error: string };
        try {
            staleRuns = await reconcileStaleRuns();
        } catch (err) {
            staleRuns = { error: err instanceof Error ? err.message.slice(0, 200) : String(err) };
        }
        return { uptimeSeconds: Math.round(process.uptime()), staleRuns };
    }
);

/**
 * Hourly safety net for the E2B Hobby limit of 10 concurrent sandboxes:
 * kills the oldest sandboxes beyond 8 that have run past the cross-user idle age.
 */
export const pruneSandboxes = inngest.createFunction(
    {
        id: "prune-sandboxes",
        name: "Prune stale E2B sandboxes",
        triggers: [{ cron: "17 * * * *" }],
        retries: 1,
    },
    async ({ step }) => {
        if (!process.env.E2B_SANDBOX_API_KEY && !process.env.E2B_API_KEY) {
            return { skipped: "E2B not configured" };
        }
        const pruned = await step.run("prune", () => pruneStaleSandboxes(8));
        return { pruned };
    }
);

/** Once a day: finishes payments whose message never arrived and checks balances against history. */
export const dailyBillingCheck = inngest.createFunction(
    {
        id: "daily-billing-check",
        name: "Check payments and balances",
        triggers: [{ cron: "40 3 * * *" }],
        retries: 1,
    },
    async () => reconcileBilling()
);

export const inngestFunctions = [
    recordGeneration,
    recordSandboxStart,
    recordClientTiming,
    keepAlive,
    pruneSandboxes,
    dailyBillingCheck,
];
