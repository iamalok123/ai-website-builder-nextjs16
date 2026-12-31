import { randomUUID } from "node:crypto";
import { describe, expect, it } from "vitest";
import { reserveCredits } from "@/lib/credits/reservations";
import { db } from "@/lib/prisma";
import { findRunOutcome } from "@/lib/run-outcome";
import { balance, createUser } from "./helpers";

const TWO_MINUTES_AGO = () => new Date(Date.now() - 120_000);

/** A build that began two minutes ago and whose project was last touched at `lastBeat`. */
async function runningBuild(lastBeat: Date) {
    const user = await createUser({ credits: 100 });
    const requestId = randomUUID();
    const project = await db.workspace.create({ data: { userId: user.id, activeRequestId: `pending:${requestId}` } });
    const reserved = await reserveCredits({ userId: user.id, action: "new_site", requestId, workspaceId: project.id });
    if (!reserved.ok) throw new Error(reserved.reason);
    await db.creditReservation.update({ where: { id: reserved.reservation.id }, data: { createdAt: TWO_MINUTES_AGO() } });
    await db.$executeRaw`UPDATE "Workspace" SET "updatedAt" = ${lastBeat} WHERE id = ${project.id}`;
    return { user, requestId, project, reservationId: reserved.reservation.id };
}

describe("what became of a run", () => {
    it("a server that went away: credits return once, and the project is free again", async () => {
        const { user, requestId, project } = await runningBuild(TWO_MINUTES_AGO());
        const answers = await Promise.all([findRunOutcome(user.id, requestId), findRunOutcome(user.id, requestId)]);
        expect(answers.map((a) => a.status)).toEqual(["lost", "lost"]);
        expect((await balance(user.id)).credits).toBe(100);
        expect((await db.workspace.findUniqueOrThrow({ where: { id: project.id } })).activeRequestId).toBeNull();
        expect((await findRunOutcome(user.id, requestId)).status).toBe("lost");
    });

    it("a build on another server is left alone", async () => {
        const { user, requestId } = await runningBuild(new Date());
        expect((await findRunOutcome(user.id, requestId)).status).toBe("running");
        expect((await balance(user.id)).credits).toBe(90);
    });

    it("a saved build is found, also after a later one", async () => {
        const { user, requestId, project, reservationId } = await runningBuild(new Date());
        await db.creditReservation.update({ where: { id: reservationId }, data: { status: "captured", settledAt: new Date() } });
        await db.workspace.update({ where: { id: project.id }, data: { activeRequestId: "a-later-run" } });
        expect(await findRunOutcome(user.id, requestId)).toEqual({ status: "saved", workspaceId: project.id });
    });

    it("tells nothing about someone else's run", async () => {
        const { requestId, user } = await runningBuild(TWO_MINUTES_AGO());
        const stranger = await createUser({ credits: 100 });
        expect(await findRunOutcome(stranger.id, requestId)).toEqual({ status: "unknown", workspaceId: null });
        expect((await balance(user.id)).credits).toBe(90);
    });

    it("a dead build doesn't lock its owner out, a living one does", async () => {
        const dead = await runningBuild(TWO_MINUTES_AGO());
        const again = () => ({ action: "new_site" as const, requestId: randomUUID(), workspaceId: null });
        expect((await reserveCredits({ userId: dead.user.id, ...again() })).ok).toBe(true);
        expect((await balance(dead.user.id)).credits).toBe(90);

        const living = await runningBuild(new Date());
        expect(await reserveCredits({ userId: living.user.id, ...again() })).toMatchObject({ ok: false, reason: "too_many_builds" });
    });
});
