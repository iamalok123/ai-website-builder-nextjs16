import { describe, expect, it, vi } from "vitest";
import { followRun, readEvents, stopRun } from "@/lib/run-client";
import type { RunEvent } from "@/lib/run-hub";

const frame = (seq: number, event: RunEvent) => `data: ${JSON.stringify({ ...event, seq })}\n\n`;
const DONE = { type: "done", version: 2 };

/** A stream that breaks after its frames, or ends normally. */
const stream = (frames: string[], breaks = false) =>
    new Response(
        new ReadableStream({
            start(controller) {
                for (const f of frames) controller.enqueue(new TextEncoder().encode(f));
                if (!breaks) controller.close();
            },
            pull(controller) {
                if (breaks) controller.error(new TypeError("network error"));
            },
        }),
        { headers: { "content-type": "text/event-stream" } }
    );
const json = (body: object, status = 200) => Response.json(body, { status });
const broken = () => Promise.reject(new TypeError("Failed to fetch"));

function follow(answers: Array<Response | (() => Promise<Response>)>, starts?: Array<Response | (() => Promise<Response>)>) {
    const next = (list: typeof answers) => async () => {
        const answer = list.shift();
        if (!answer) throw new Error("asked too often");
        return typeof answer === "function" ? answer() : answer;
    };
    const seen: RunEvent[] = [];
    const states: string[] = [];
    const fetcher = vi.fn(next(answers));
    const start = starts && vi.fn(next(starts));
    const end = followRun({
        requestId: "r1",
        ...(start ? { start } : {}),
        onEvent: (e) => void seen.push(e),
        onConnection: (s) => void states.push(s),
        signal: new AbortController().signal,
        fetcher: fetcher as unknown as typeof fetch,
        wait: async () => {},
    });
    return { end, seen, states, fetcher, start };
}

describe("following a run", () => {
    it("joins again where the line broke, and sends the request only once", async () => {
        const { end, seen, states, fetcher, start } = follow(
            [broken, stream([frame(3, { type: "file", n: 3 }), frame(4, DONE)])],
            [stream([frame(1, { type: "file", n: 1 }), frame(2, { type: "file", n: 2 })], true)]
        );
        expect((await end).type).toBe("done");
        expect(seen.map((e) => e.n)).toEqual([1, 2, 3]);
        expect(states).toEqual(["lost", "back"]);
        expect(start).toHaveBeenCalledTimes(1);
        expect(fetcher).toHaveBeenLastCalledWith("/api/runs/r1?after=2", expect.anything());
    });

    it("sends again only after the server says that nothing arrived", async () => {
        const { end, start } = follow([json({ status: "unknown" }, 404)], [broken, stream([frame(1, DONE)])]);
        expect((await end).type).toBe("done");
        expect(start).toHaveBeenCalledTimes(2);
    });

    it("joins the first build when the request was already accepted", async () => {
        const { end, start } = follow([stream([frame(1, DONE)])], [json({ code: "DUPLICATE_REQUEST" }, 409)]);
        expect((await end).type).toBe("done");
        expect(start).toHaveBeenCalledTimes(1);
    });

    it.each([
        [{ status: "saved", workspaceId: "w1" }, { type: "saved", workspaceId: "w1" }],
        [{ status: "lost" }, { type: "lost" }],
        [{ status: "ended" }, { type: "ended" }],
    ])("reports %o", async (answer, expected) => {
        expect(await follow([json({ status: "running" }), json({}, 502), json(answer)]).end).toEqual(expected);
    });

    it("passes refusals on without trying again", async () => {
        const { end, start } = follow([], [json({ code: "INSUFFICIENT_CREDITS" }, 402)]);
        expect(await end).toMatchObject({ type: "refused", response: { status: 402 } });
        expect(start).toHaveBeenCalledTimes(1);
    });

    it("gives up on a server that keeps failing", async () => {
        const starts = Array.from({ length: 10 }, () => json({}, 500));
        const { end, start } = follow(Array.from({ length: 10 }, () => json({ status: "unknown" }, 404)), starts);
        expect((await end).type).toBe("refused");
        expect(start).toHaveBeenCalledTimes(6);
    });

    it("notices a line that went silent", async () => {
        const silent = new ReadableStream<Uint8Array>({ start: (c) => c.enqueue(new TextEncoder().encode(frame(1, { type: "file" }))) });
        const read = async () => {
            for await (const item of readEvents(silent, 30)) expect(item.seq).toBe(1);
        };
        await expect(read()).rejects.toThrow("silent");
    });

    it("tries Stop again when it doesn't get through", async () => {
        const fetcher = vi.fn().mockRejectedValueOnce(new TypeError("offline")).mockResolvedValueOnce(new Response("{}"));
        expect(await stopRun("r1", fetcher as unknown as typeof fetch)).toBe(true);
        expect(fetcher).toHaveBeenCalledTimes(2);
    });
});

it("passes on how long a run has been going, from its stream and from another server", async () => {
    const joined = stream([frame(1, DONE)]);
    joined.headers.set("x-run-elapsed-ms", "61000");
    const answers = [json({ status: "running", workspaceId: "w", elapsedMs: 58_000 }), joined];
    const elapsed: number[] = [];
    const end = await followRun({
        requestId: "r1",
        onEvent: () => {},
        onElapsed: (ms) => void elapsed.push(ms),
        signal: new AbortController().signal,
        fetcher: async () => answers.shift()!,
        wait: async () => {},
    });
    expect(end.type).toBe("done");
    expect(elapsed).toEqual([58_000, 61_000]);
});
