import { describe, expect, it } from "vitest";
import { resolveAuthSetup } from "@/lib/auth/mode";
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

describe("which sign-in system a build uses", () => {
    const ready = {
        BETTER_AUTH_SECRET: "x".repeat(32),
        RENDER_EXTERNAL_URL: "https://app.example.test",
        GOOGLE_CLIENT_ID: "id",
        GOOGLE_CLIENT_SECRET: "secret",
    };

    it("switches only when the secret, the address and Google are all set", () => {
        expect(resolveAuthSetup(ready)).toEqual({ provider: "better-auth", methods: ["google"] });
        for (const key of Object.keys(ready)) {
            expect(resolveAuthSetup({ ...ready, [key]: "" }).provider).toBe("clerk");
        }
    });

    it("offers GitHub and email only when they can work", () => {
        const gmail = {
            EMAIL_PROVIDER: "gmail",
            GMAIL_SENDER: "a@example.test",
            GMAIL_CLIENT_ID: "a",
            GMAIL_CLIENT_SECRET: "b",
            GMAIL_REFRESH_TOKEN: "c",
        };
        expect(resolveAuthSetup({ ...ready, GITHUB_CLIENT_ID: "a", GITHUB_CLIENT_SECRET: "b", ...gmail }).methods).toEqual([
            "google",
            "github",
            "email",
        ]);
        expect(resolveAuthSetup({ ...ready, ...gmail, GMAIL_REFRESH_TOKEN: "" }).methods).toEqual(["google"]);
    });
});
