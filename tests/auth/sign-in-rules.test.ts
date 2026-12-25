import { describe, expect, it } from "vitest";
import { appUrlFrom, isEmailAccepted, isEmailConfigured, missingAuthSettings, resolveAuthMethods } from "@/lib/auth/mode";
import { safeReturnPath } from "@/lib/auth/return-path";

describe("where people go after signing in", () => {
    it.each(["/projects", "/workspace?id=ws_1", "/#pricing", "/workspace?prompt=a%20b"])("keeps %s", (path) => {
        expect(safeReturnPath(path)).toBe(path);
    });

    it.each([
        "https://evil.test",
        "//evil.test",
        "/\\evil.test",
        "/%09/evil.test\n",
        "javascript:alert(1)",
        "/x/..//evil.test",
        "/api/auth/sign-out",
        "/sign-in?next=/sign-in",
        `/${"a".repeat(3000)}`,
        undefined,
    ])("replaces %s", (path) => {
        expect(safeReturnPath(path, "/")).toBe("/");
    });
});

it("follows the development server's port on localhost, and nowhere else", () => {
    const local = { BETTER_AUTH_URL: "http://localhost:3000", PORT: "3001" };
    expect(appUrlFrom({ ...local, NODE_ENV: "development" })).toBe("http://localhost:3001");
    expect(appUrlFrom({ ...local, NODE_ENV: "production" })).toBe("http://localhost:3000");
    expect(appUrlFrom({ BETTER_AUTH_URL: "https://app.example.test/", PORT: "10000", NODE_ENV: "development" })).toBe("https://app.example.test");
});

describe("which sign-in methods a build offers", () => {
    const ready = {
        BETTER_AUTH_SECRET: "x".repeat(32),
        RENDER_EXTERNAL_URL: "https://app.example.test",
        GOOGLE_CLIENT_ID: "id",
        GOOGLE_CLIENT_SECRET: "secret",
    };

    it("refuses to build a site nobody could sign in to", () => {
        expect(missingAuthSettings(ready)).toEqual([]);
        for (const key of Object.keys(ready)) expect(missingAuthSettings({ ...ready, [key]: "" })).toHaveLength(1);
    });

    it("always offers email, and knows when messages can be sent", () => {
        const gmail = {
            EMAIL_PROVIDER: "gmail",
            GMAIL_SENDER: "a@example.test",
            GMAIL_CLIENT_ID: "a",
            GMAIL_CLIENT_SECRET: "b",
            GMAIL_REFRESH_TOKEN: "c",
        };
        expect(resolveAuthMethods(ready)).toEqual(["google", "email"]);
        expect(isEmailConfigured({ ...ready, ...gmail })).toBe(true);
        expect(isEmailConfigured({ ...ready, ...gmail, GMAIL_REFRESH_TOKEN: "" })).toBe(false);
        // An unconfirmed address counts only while nobody can be asked to confirm it.
        expect(isEmailAccepted(false, { ...ready, ...gmail })).toBe(false);
        expect(isEmailAccepted(true, { ...ready, ...gmail })).toBe(true);
        expect(isEmailAccepted(false, ready)).toBe(true);
    });
});
