import { describe, expect, it, vi } from "vitest";
import { EditSaver } from "@/lib/edit-saver";

/** A server that, like the real one, only accepts the version it has. */
function setup() {
    const server = { version: 1, code: "start", online: true };
    const screen = { code: "start" };
    const save = vi.fn(async (code: string, expected: number) => {
        await new Promise((r) => setTimeout(r, 5));
        if (!server.online) throw new Error("offline");
        if (expected !== server.version) return { saved: false, conflict: true };
        server.code = code;
        return { saved: true, version: ++server.version };
    });
    const saver = new EditSaver<string>(1);
    const flush = () => saver.flush({ read: () => screen.code, save });
    const type = (code: string) => {
        screen.code = code;
        saver.touch();
    };
    return { server, save, saver, type, flush };
}

describe("saving what someone types", () => {
    it("does nothing without an edit", async () => {
        const { save, flush } = setup();
        expect(await flush()).toBe("clean");
        expect(save).not.toHaveBeenCalled();
    });

    it("a build started while a save is on its way does not see a false conflict", async () => {
        const { saver, server, type, flush } = setup();
        type("a");
        const auto = flush();
        type("ab");
        const beforeBuild = flush();
        expect([await auto, await beforeBuild]).not.toContain("conflict");
        expect(server.code).toBe("ab");
        expect(saver.dirty).toBe(false);
    });

    it("keeps the edit as unsaved while offline, and saves it later", async () => {
        const { saver, server, type, flush } = setup();
        server.online = false;
        type("a");
        expect(await flush()).toBe("failed");
        expect(saver.dirty).toBe(true);
        server.online = true;
        expect(await flush()).toBe("saved");
        expect(server.code).toBe("a");
    });

    it("keeps the edit of someone who was signed out, and saves it once they are back", async () => {
        const { saver, save, server, type, flush } = setup();
        type("a");
        save.mockResolvedValueOnce({ saved: false, signedOut: true } as never);
        expect(await flush()).toBe("signed-out");
        expect(saver.dirty).toBe(true);
        expect(await flush()).toBe("saved");
        expect(server.code).toBe("a");
    });

    it("reports a change from another tab and never overwrites it", async () => {
        const { saver, server, type, flush } = setup();
        server.version = 2;
        server.code = "other tab";
        type("mine");
        expect(await flush()).toBe("conflict");
        expect(server.code).toBe("other tab");
        expect(saver.dirty).toBe(true);
    });

    it("has nothing to save after the server's version replaced the screen", async () => {
        const { saver, save, type, flush } = setup();
        type("a");
        saver.reset();
        expect(await flush()).toBe("clean");
        expect(save).not.toHaveBeenCalled();
    });

    it("does not take back a newer version when a slow save answers late", async () => {
        const { saver, server, save, type, flush } = setup();
        type("a");
        const slow = flush();
        await Promise.resolve();
        saver.reset();
        saver.setVersion(9);
        await slow;
        server.version = 9;
        type("b");
        expect(await flush()).toBe("saved");
        expect(save).toHaveBeenLastCalledWith("b", 9);
    });
});
