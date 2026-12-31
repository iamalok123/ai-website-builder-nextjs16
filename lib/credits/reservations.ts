import "server-only";
import { db } from "@/lib/prisma";
import {
    AUTO_FIX_WINDOW_MS,
    AUTO_FIXES_PER_DAY,
    costOf,
    FIXES_IN_A_ROW,
    FREE_STOPS_PER_DAY,
    MAX_FAILED_RUNS_PER_DAY,
    type RunAction,
} from "@/lib/plans/catalog";
import { PLAN_LIMITS } from "@/lib/plans/entitlements";
import {
    applyCreditChange,
    CREDIT_TX_OPTIONS,
    lockAccount,
    type CreditAccount,
    type Tx,
} from "@/lib/credits/account";
import { pendingRequestId, pendingRunMarker, RUN_SILENT_MS } from "@/lib/run-state";

/**
 * A reservation is the receipt for one AI run.
 *
 *   reserved -> captured   the project was saved, the credits are spent. Also a run that was
 *                          stopped after its code was shown, once the day's free stops are used
 *   reserved -> released   the run failed or stopped, the credits went back
 *
 * Both end states are final and only one caller can reach them, so a run is never
 * charged or refunded twice.
 */

/** The clean-up job treats runs older than this as dead. */
export const STALE_RESERVATION_MS = 15 * 60 * 1000;
/** A dead run must not lock its owner out for that long, so a new attempt clears it sooner. */
const BLOCKING_RESERVATION_MS = 10 * 60 * 1000;
/** A run still working after this long is ended by its own server, before the two limits above. */
export const RUN_DEADLINE_MS = 8 * 60 * 1000;

/** `_with_code`: the run ended after code had already reached the person's screen. */
export type ReleaseReason = "failed" | "failed_with_code" | "stopped" | "stopped_with_code" | "stale" | "queue_timeout";

const DAY_MS = 24 * 60 * 60 * 1000;

export interface Reservation {
    id: string;
    cost: number;
}

export type ReserveResult =
    | { ok: true; reservation: Reservation; account: CreditAccount }
    | { ok: false; reason: "insufficient"; needed: number; available: number }
    | { ok: false; reason: "duplicate" | "project_busy" | "user_not_found" }
    | { ok: false; reason: "no_auto_fix" }
    | { ok: false; reason: "too_many_failures" }
    | { ok: false; reason: "too_many_builds"; limit: number };

/** Repairs that start by themselves must not use up what a person is allowed. */
const ASKED_FOR = { action: { not: "auto_fix" } } as const;

/** Runs of the last 24 hours that were refunded for this reason. */
const refundedToday = (tx: Tx, userId: string, reason: ReleaseReason) =>
    tx.creditReservation.count({
        where: { userId, ...ASKED_FOR, status: "released", releaseReason: reason, settledAt: { gt: new Date(Date.now() - DAY_MS) } },
    });

async function releaseInTx(
    tx: Tx,
    account: CreditAccount,
    reservation: { id: string; cost: number; purchasedPart: number },
    reason: ReleaseReason
): Promise<boolean> {
    const won = await tx.creditReservation.updateMany({
        where: { id: reservation.id, status: "reserved" },
        data: { status: "released", releaseReason: reason, settledAt: new Date() },
    });
    if (won.count !== 1) return false;
    if (reservation.cost === 0) return true;
    return applyCreditChange(tx, account, {
        type: "run_released",
        amount: reservation.cost,
        purchasedAmount: reservation.purchasedPart,
        idempotencyKey: `release:${reservation.id}`,
        reservationId: reservation.id,
        note: reason,
    });
}

/**
 * An error report comes from the browser, so its price can't be proven. A real error rarely needs
 * more than a few tries, so a longer series is charged as the ordinary changes it then most likely is.
 */
async function priceable(tx: Tx, userId: string, action: RunAction): Promise<RunAction> {
    if (action !== "fix") return action;
    const latest = await tx.creditReservation.findMany({
        where: { userId, ...ASKED_FOR, status: { not: "released" } },
        orderBy: { createdAt: "desc" },
        take: FIXES_IN_A_ROW,
        select: { action: true },
    });
    return latest.length === FIXES_IN_A_ROW && latest.every((run) => run.action === "fix") ? "change" : "fix";
}

/**
 * The browser says that a preview crashed, which can't be proven, so a free repair belongs to a build:
 * one for each that was saved, soon after it, whether the repair works or not.
 */
async function mayAutoFix(tx: Tx, userId: string, workspaceId: string | null): Promise<boolean> {
    if (!workspaceId) return false;
    const now = Date.now();
    const build = await tx.creditReservation.findFirst({
        where: { userId, workspaceId, ...ASKED_FOR, status: "captured", releaseReason: null },
        orderBy: { settledAt: "desc" },
        select: { settledAt: true },
    });
    if (!build?.settledAt || now - build.settledAt.getTime() > AUTO_FIX_WINDOW_MS) return false;
    const [sinceBuild, today] = await Promise.all([
        tx.creditReservation.count({ where: { userId, workspaceId, action: "auto_fix", createdAt: { gte: build.settledAt } } }),
        tx.creditReservation.count({ where: { userId, action: "auto_fix", createdAt: { gt: new Date(now - DAY_MS) } } }),
    ]);
    return sinceBuild === 0 && today < AUTO_FIXES_PER_DAY;
}

/** Runs whose server went away: a living one touches its project every few seconds. */
async function silentRuns(
    tx: Tx,
    userId: string,
    runs: Array<{ requestId: string; workspaceId: string | null; createdAt: Date }>
): Promise<Set<string>> {
    const before = new Date(Date.now() - RUN_SILENT_MS);
    const old = runs.filter((run) => run.workspaceId && run.createdAt < before);
    if (old.length === 0) return new Set();
    const projects = await tx.workspace.findMany({
        where: {
            userId,
            activeRequestId: { in: old.map((run) => pendingRunMarker(run.requestId)!) },
            updatedAt: { lt: before },
        },
        select: { activeRequestId: true },
    });
    return new Set(projects.map((project) => pendingRequestId(project.activeRequestId)!));
}

/** Takes the price of a run up front, monthly credits first. */
export async function reserveCredits(input: {
    userId: string;
    action: RunAction;
    requestId: string;
    workspaceId: string | null;
}): Promise<ReserveResult> {
    const { userId, requestId, workspaceId } = input;

    return db.$transaction(async (tx): Promise<ReserveResult> => {
        const account = await lockAccount(tx, userId);
        if (!account) return { ok: false, reason: "user_not_found" };

        const [repeat, active] = await Promise.all([
            tx.creditReservation.findUnique({
                where: { userId_requestId: { userId, requestId } },
                select: { id: true },
            }),
            tx.creditReservation.findMany({
                where: { userId, status: "reserved" },
                select: { id: true, cost: true, purchasedPart: true, workspaceId: true, requestId: true, createdAt: true, action: true },
            }),
        ]);
        if (repeat) return { ok: false, reason: "duplicate" };

        const cutoff = Date.now() - BLOCKING_RESERVATION_MS;
        const silent = await silentRuns(tx, userId, active);
        const live = [];
        for (const run of active) {
            if (run.createdAt.getTime() < cutoff || silent.has(run.requestId)) await releaseInTx(tx, account, run, "stale");
            else live.push(run);
        }
        if (workspaceId && live.some((run) => run.workspaceId === workspaceId)) {
            return { ok: false, reason: "project_busy" };
        }
        const isAutoFix = input.action === "auto_fix";
        if (isAutoFix && !(await mayAutoFix(tx, userId, workspaceId))) return { ok: false, reason: "no_auto_fix" };
        if ((await refundedToday(tx, userId, "failed_with_code")) >= MAX_FAILED_RUNS_PER_DAY) {
            return { ok: false, reason: "too_many_failures" };
        }
        const limit = PLAN_LIMITS[account.plan].concurrentBuilds;
        if (!isAutoFix && live.filter((run) => run.action !== "auto_fix").length >= limit) return { ok: false, reason: "too_many_builds", limit };

        const action = await priceable(tx, userId, input.action);
        const cost = costOf(action);
        if (account.credits < cost) {
            return { ok: false, reason: "insufficient", needed: cost, available: account.credits };
        }

        const purchasedAfter = Math.min(account.purchased, account.credits - cost);
        const purchasedPart = account.purchased - purchasedAfter;
        const reservation = await tx.creditReservation.create({
            data: { userId, workspaceId, requestId, action, cost, purchasedPart, status: "reserved" },
            select: { id: true },
        });
        if (cost > 0) await applyCreditChange(tx, account, {
            type: "run_reserved",
            amount: -cost,
            purchasedAmount: -purchasedPart,
            idempotencyKey: `reserve:${reservation.id}`,
            reservationId: reservation.id,
            note: action,
        });
        return { ok: true, reservation: { id: reservation.id, cost }, account };
    }, CREDIT_TX_OPTIONS);
}

/** Links a run to the project that was created for it after the credits were taken. */
export async function attachReservationToWorkspace(reservationId: string, workspaceId: string): Promise<void> {
    await db.creditReservation.updateMany({
        where: { id: reservationId, status: "reserved" },
        data: { workspaceId },
    });
}

/**
 * Marks the credits as spent. Call it inside the transaction that saves the project.
 * Returns false when the run was already refunded; the project is then saved for free,
 * because losing a few credits is better than losing someone's work.
 */
export async function captureReservation(tx: Tx, reservationId: string): Promise<boolean> {
    const captured = await tx.creditReservation.updateMany({
        where: { id: reservationId, status: "reserved" },
        data: { status: "captured", settledAt: new Date() },
    });
    if (captured.count !== 1) {
        console.warn("[credits] Run finished after its credits were returned; saved without charge.", reservationId);
    }
    return captured.count === 1;
}

/**
 * Settles a run that did not save. The credits go back, except when someone keeps stopping runs after
 * reading their code. Returns whether they went back. Safe to call more than once.
 */
export async function releaseReservation(reservationId: string, reason: ReleaseReason): Promise<boolean> {
    return db.$transaction(async (tx) => {
        const reservation = await tx.creditReservation.findUnique({
            where: { id: reservationId },
            select: { id: true, userId: true, cost: true, purchasedPart: true, status: true },
        });
        if (!reservation || reservation.status !== "reserved") return false;
        const account = await lockAccount(tx, reservation.userId);
        if (!account) return false;
        if (reason === "stopped_with_code" && reservation.cost > 0) {
            // The account is locked, so two stops at the same moment can't both be the last free one.
            if ((await refundedToday(tx, reservation.userId, reason)) >= FREE_STOPS_PER_DAY) {
                await tx.creditReservation.updateMany({
                    where: { id: reservation.id, status: "reserved" },
                    data: { status: "captured", releaseReason: reason, settledAt: new Date() },
                });
                return false;
            }
        }
        return releaseInTx(tx, account, reservation, reason);
    }, CREDIT_TX_OPTIONS);
}

/** Refunds runs whose server process died. Safe to run repeatedly and concurrently. */
export async function releaseStaleReservations(
    now = Date.now(),
    limit = 50
): Promise<{ scanned: number; refunded: number }> {
    const stale = await db.creditReservation.findMany({
        where: { status: "reserved", createdAt: { lt: new Date(now - STALE_RESERVATION_MS) } },
        select: { id: true },
        orderBy: { createdAt: "asc" },
        take: limit,
    });
    let refunded = 0;
    for (const { id } of stale) {
        try {
            if (await releaseReservation(id, "stale")) refunded++;
        } catch (err) {
            console.error("[credits] Could not release stale run", id, err);
        }
    }
    return { scanned: stale.length, refunded };
}

/** Turns a refusal into the response the workspace shows. */
export function reserveFailureResponse(result: Extract<ReserveResult, { ok: false }>): Response {
    switch (result.reason) {
        case "insufficient":
            return Response.json(
                {
                    code: "INSUFFICIENT_CREDITS",
                    message: `This needs ${result.needed} credits and you have ${result.available}.`,
                    needed: result.needed,
                    available: result.available,
                },
                { status: 402 }
            );
        case "duplicate":
            return Response.json(
                { code: "DUPLICATE_REQUEST", message: "This request was already received." },
                { status: 409 }
            );
        case "project_busy":
            return Response.json(
                { code: "PROJECT_BUSY", message: "This project is already being built. Wait for it to finish." },
                { status: 409 }
            );
        case "no_auto_fix":
            return Response.json(
                { code: "NO_AUTO_FIX", message: "This build was already repaired once. Click Fix it to try again." },
                { status: 409 }
            );
        case "too_many_failures":
            return Response.json(
                {
                    code: "TOO_MANY_FAILURES",
                    message: "Several of your builds failed today, so new ones are paused. You weren't charged. Please try again in a few hours.",
                },
                { status: 429 }
            );
        case "too_many_builds":
            return Response.json(
                {
                    code: "TOO_MANY_BUILDS",
                    message:
                        result.limit === 1
                            ? "You already have a build running. Wait for it to finish, or upgrade to run more at once."
                            : `You already have ${result.limit} builds running. Wait for one to finish.`,
                },
                { status: 409 }
            );
        case "user_not_found":
            return Response.json({ message: "User not found" }, { status: 404 });
    }
}
