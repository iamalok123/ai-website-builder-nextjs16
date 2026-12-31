import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { ELAPSED_HEADER, RunHub, type Run } from "@/lib/run-hub";

const ids = { userId: "u1", requestId: "r1", workspaceId: null };
const events = (text: string) => [...text.matchAll(/^data: (.*)$/gm)].map((m) => JSON.parse(m[1]) as { type: string; n?: number });
const tick = () => new Promise((resolve) => setImmediate(resolve));

/** A run that waits until the test lets it finish. */
function openRun(hub: RunHub, options = ids) {
    let finish!: () => void;
    const work = vi.fn((run: Run) => new Promise<void>((resolve) => {
        finish = resolve;
        run.signal.addEventListener("abort", () => resolve());
    }));
    return { run: hub.start(options, work), finish: () => finish() };
}

describe("run hub", () => {
    it("tells every page how long the run has been going", async () => {
        vi.useFakeTimers({ toFake: ["Date"] });
        const hub = new RunHub();
        const { run, finish } = openRun(hub);
        const elapsed = () => run.watch().headers.get(ELAPSED_HEADER);
        expect(elapsed()).toBe("0");
        vi.setSystemTime(Date.now() + 42_000);
        expect(elapsed()).toBe("42000");
        finish();
        vi.useRealTimers();
    });

    beforeEach(() => void vi.spyOn(console, "error").mockImplementation(() => {}));
    afterEach(() => void vi.restoreAllMocks());

    it("keeps working when the page leaves, and a new page gets everything", async () => {
        const hub = new RunHub();
        const { run, finish } = openRun(hub);
        const page = run.watch();
        run.send({ type: "file", n: 1 });
        await page.body!.cancel();
        run.send({ type: "file", n: 2 });
        expect(run.signal.aborted).toBe(false);

        const later = hub.find("u1", "r1")!.watch();
        run.send({ type: "done", n: 3 });
        finish();
        expect(events(await later.text()).map((e) => e.n)).toEqual([1, 2, 3]);
    });

    it("continues after the last event a page has seen", async () => {
        const { run, finish } = openRun(new RunHub());
        for (let n = 1; n <= 4; n++) run.send({ type: "file", n });
        const page = run.watch(3);
        finish();
        const seen = events(await page.text());
        expect(seen.map((e) => e.n ?? e.type)).toEqual([4, "stopped"]);
    });

    it("keeps only the newest of repeated thoughts, and only the result at the end", async () => {
        const { run, finish } = openRun(new RunHub());
        for (let n = 1; n <= 50; n++) run.send({ type: "thought", n });
        const early = run.watch();
        run.send({ type: "done", n: 99 });
        run.send({ type: "file", n: 100 });
        const late = run.watch();
        finish();
        expect(events(await early.text()).map((e) => e.n)).toEqual([50, 99]);
        expect(events(await late.text()).map((e) => e.n)).toEqual([99]);
    });

    it("stops only for its owner, and answers when the work has ended", async () => {
        const hub = new RunHub();
        const { run } = openRun(hub);
        expect(hub.find("u2", "r1")).toBeUndefined();
        expect(await hub.stop("u2", "r1")).toBe(false);
        expect(run.signal.aborted).toBe(false);
        expect(await hub.stop("u1", "r1")).toBe(true);
        expect(run.signal.aborted).toBe(true);
    });

    it("a Stop that overtakes its request still stops it", async () => {
        const hub = new RunHub();
        await hub.stop("u1", "r1");
        expect(openRun(hub).run.signal.aborted).toBe(true);
        expect(openRun(hub, { ...ids, userId: "u2" }).run.signal.aborted).toBe(false);
    });

    it("stops the builds of a deleted project and no others", async () => {
        const hub = new RunHub();
        const mine = openRun(hub, { ...ids, workspaceId: "w1" as never }).run;
        const other = openRun(hub, { ...ids, requestId: "r2", workspaceId: "w2" as never }).run;
        await hub.stopProject("u1", "w1");
        expect([mine.signal.aborted, other.signal.aborted]).toEqual([true, false]);
    });

    it("survives an unexpected error and tells every page", async () => {
        const hub = new RunHub();
        const run = hub.start(ids, async () => {
            await tick();
            throw new Error("boom");
        });
        expect(events(await run.watch().text())).toEqual([{ type: "stopped", seq: 1 }]);
        await run.finished;
    });

    it("cuts off a page that never reads, without touching the run", async () => {
        const { run, finish } = openRun(new RunHub());
        const stuck = run.watch();
        const code = "x".repeat(1024 * 1024);
        for (let n = 0; n < 30; n++) run.send({ type: "file", n, code });
        run.send({ type: "done" });
        finish();
        expect((await stuck.text()).length).toBeLessThan(12 * 1024 * 1024);
        expect(run.signal.aborted).toBe(false);
    });
});
