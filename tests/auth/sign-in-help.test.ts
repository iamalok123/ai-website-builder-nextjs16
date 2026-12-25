import { afterEach, describe, expect, it, vi } from "vitest";
import { errorText } from "@/components/auth/AuthForm";
import { inAppBrowser } from "@/lib/auth/in-app-browser";
import { persistPendingProject } from "@/lib/landing-prompt";

describe("browsers inside other apps", () => {
    const iphone = "Mozilla/5.0 (iPhone; CPU iPhone OS 17_5 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko)";
    const android = "Mozilla/5.0 (Linux; Android 14; Pixel 8";

    it.each([
        [`${iphone} Mobile/15E148 [LinkedInApp]/9.29`, "LinkedIn"],
        [`${iphone} Mobile/15E148 Instagram 330.0.0`, "Instagram"],
        [`${iphone} Mobile/15E148 [FBAN/FBIOS;FBAV/450.0]`, "Facebook"],
        [`${iphone} Mobile/15E148 Twitter for iPhone/10.2`, "X"],
        [`${android}; wv) AppleWebKit/537.36 Version/4.0 Chrome/131.0.0.0 Mobile Safari/537.36`, "another"],
    ])("recognises %s", (userAgent, app) => {
        expect(inAppBrowser(userAgent)).toBe(app);
    });

    it.each([
        `${iphone} Version/17.5 Mobile/15E148 Safari/604.1`,
        `${iphone} CriOS/131.0.0.0 Mobile/15E148 Safari/604.1`,
        `${android}) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Mobile Safari/537.36`,
        "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36",
        "Mozilla/5.0 (Windows NT 10.0; Win64; x64; rv:133.0) Gecko/20100101 Firefox/133.0",
    ])("leaves a normal browser alone: %s", (userAgent) => {
        expect(inAppBrowser(userAgent)).toBeNull();
    });
});

it("says how long to wait, and never blames the person when the server is down", () => {
    expect(errorText({ status: 429 }, "sign-in")).toContain("Wait a minute");
    expect(errorText({ status: 429 }, "sign-up")).toContain("in an hour");
    expect(errorText({ status: 503 })).toContain("can't be reached");
    expect(errorText({ status: 401, code: "INVALID_EMAIL_OR_PASSWORD" })).toContain("No account yet?");
});

describe("the prompt someone wrote before signing in", () => {
    afterEach(() => vi.unstubAllGlobals());

    const browserWithRoomFor = (room: number) => {
        const stored = new Map([["zephyre_pending_project", "an older prompt"]]);
        vi.stubGlobal("sessionStorage", {
            setItem: (key: string, value: string) => {
                if (value.length > room) throw new Error("QuotaExceededError");
                stored.set(key, value);
            },
            removeItem: (key: string) => stored.delete(key),
        });
        return () => stored.get("zephyre_pending_project");
    };
    const files = [{ name: "notes.txt", type: "text/plain", size: 900, content: "x".repeat(900) }] as never;

    it("is kept with its files, or without them when they don't fit", () => {
        const roomy = browserWithRoomFor(5_000);
        expect(persistPendingProject({ prompt: "A shop", webSearch: false, files })).toBe("all");
        expect(roomy()).toContain("notes.txt");

        const small = browserWithRoomFor(100);
        expect(persistPendingProject({ prompt: "A shop", webSearch: false, files })).toBe("prompt");
        expect(small()).toBe('{"prompt":"A shop"}');
    });

    it("never leaves an older prompt to be built instead", () => {
        const full = browserWithRoomFor(0);
        expect(persistPendingProject({ prompt: "A shop", webSearch: false, files })).toBe("nothing");
        expect(full()).toBeUndefined();
    });
});
