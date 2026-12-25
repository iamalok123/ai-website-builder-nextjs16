import "server-only";
import { db } from "@/lib/prisma";
import { DAILY_LIMITS } from "@/lib/plans/entitlements";
import { collectTokens, type TokenUsageRow } from "@/lib/credits/token-recorder";
import { CREDIT_TX_OPTIONS } from "@/lib/credits/account";

export interface UsageContext {
    userId: string;
    workspaceId?: string | null;
    requestId?: string | null;
    reservationId?: string | null;
}

/** Runs `work` and saves its token use afterwards. A failed write never affects the run. */
export async function withUsageTracking<T>(context: UsageContext, work: () => Promise<T>): Promise<T> {
    const rows: TokenUsageRow[] = [];
    try {
        return await collectTokens(rows, work);
    } finally {
        if (rows.length > 0) {
            await db.aiUsage
                .createMany({ data: rows.map((row) => ({ ...context, ...row })) })
                .catch((err: unknown) => console.error("[usage] Could not save token use:", err));
        }
    }
}

export function startOfUtcDay(now = new Date()): Date {
    return new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate()));
}

type DailyTool = keyof typeof DAILY_LIMITS;
const DAILY_LABEL: Record<DailyTool, string> = { research: "research runs", audit: "visual checks" };

/**
 * Takes one of today's runs of a credit-free tool. The count and the new row happen
 * under one lock, so parallel requests can't slip past the limit. Call `giveBack`
 * when the run fails through no fault of the user.
 */
export async function claimDailyRun(
    userId: string,
    tool: DailyTool
): Promise<{ ok: true; giveBack: () => Promise<void> } | { ok: false; response: Response }> {
    const limit = DAILY_LIMITS[tool];
    const stage = `${tool}_run`;
    const id = await db.$transaction(async (tx) => {
        await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtextextended(${`${stage}:${userId}`}, 0))`;
        const used = await tx.aiUsage.count({ where: { userId, stage, createdAt: { gte: startOfUtcDay() } } });
        if (used >= limit) return null;
        const row = await tx.aiUsage.create({ data: { userId, stage, model: "-" }, select: { id: true } });
        return row.id;
    }, CREDIT_TX_OPTIONS);

    if (!id) {
        const message = `You've used today's ${limit} ${DAILY_LABEL[tool]}. They reset at midnight UTC.`;
        return { ok: false, response: Response.json({ code: "DAILY_LIMIT", message, error: message }, { status: 429 }) };
    }
    return {
        ok: true,
        giveBack: async () => {
            await db.aiUsage.deleteMany({ where: { id } }).catch(() => undefined);
        },
    };
}

interface RunSource {
    start: (controller: ReadableStreamDefaultController<Uint8Array>) => Promise<void>;
    cancel: () => void;
}

/** Wraps a streaming run so its token use is saved. `context` may be completed while it runs. */
export function trackedStream(context: UsageContext, source: RunSource): ReadableStream<Uint8Array> {
    return new ReadableStream<Uint8Array>({
        start: (controller) => withUsageTracking(context, () => source.start(controller)),
        cancel: () => source.cancel(),
    });
}
