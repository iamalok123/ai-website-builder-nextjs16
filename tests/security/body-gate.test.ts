import { describe, expect, it } from "vitest";
import { withBodyRoom } from "@/lib/body-gate";

const request = (bytes: number | null) =>
    new Request("http://localhost/x", { method: "POST", body: "x", headers: bytes === null ? {} : { "content-length": String(bytes) } });

/** Starts reading and stays busy until told to finish. */
function busy(userId: string, bytes: number | null = 5_000_000) {
    let finish!: () => void;
    const result = withBodyRoom(request(bytes), userId, () => new Promise<string>((resolve) => (finish = () => resolve("read"))));
    return { result, finish: () => finish?.() };
}

describe("room for large requests", () => {
    it("reads two per person and six in all, and makes room again afterwards", async () => {
        const mine = [busy("a"), busy("a")];
        expect((await busy("a").result).ok).toBe(false);
        const others = [busy("b"), busy("b"), busy("c"), busy("c")];
        const refused = await busy("d").result;
        expect(!refused.ok && refused.response.status).toBe(429);

        for (const one of [...mine, ...others]) one.finish();
        await Promise.all([...mine, ...others].map((one) => one.result));
        expect(await withBodyRoom(request(5_000_000), "d", async () => "read")).toEqual({ ok: true, value: "read" });
    });

    it("counts a body without a declared length as large, and never holds up small ones", async () => {
        const open = [busy("e", null), busy("e", null)];
        expect((await busy("e", null).result).ok).toBe(false);
        expect((await withBodyRoom(request(500), "e", async () => "read")).ok).toBe(true);
        for (const one of open) one.finish();
        await Promise.all(open.map((one) => one.result));
    });

    it("gives the place back when reading fails", async () => {
        for (let i = 0; i < 8; i++) {
            await expect(withBodyRoom(request(5_000_000), "f", () => Promise.reject(new Error("cut off")))).rejects.toThrow("cut off");
        }
        expect((await withBodyRoom(request(5_000_000), "f", async () => "read")).ok).toBe(true);
    });
});
