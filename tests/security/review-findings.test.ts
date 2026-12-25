import { beforeEach, describe, expect, it, vi } from "vitest";
import { GenAiCodeRequestSchema, MAX_REQUEST_TEXT_CHARS, parseJsonBodyWithSchema } from "@/lib/ai-request-schema";
import { readAiBody } from "@/lib/ai-route-guard";
import { fixReactImports } from "@/lib/autofix";
import { isCommonJsServerCode, normalizeCssForTailwindV4, stripTailwindCdnScript, upgradeErrorBridge } from "@/lib/e2b-scripts";
import { resetRateLimits } from "@/lib/rate-limit";
import { rewriteProxyResponseBody } from "@/lib/sandbox-proxy";
import { storable } from "@/lib/storable";

const post = (body: unknown) => new Request("http://localhost/api", { method: "POST", body: JSON.stringify(body) });
const user = (content: string, extra = {}) => ({ role: "user", content, ...extra });

describe("one request can't freeze the server", () => {
    const spaces = " ".repeat(200_000);
    const cases: Array<[string, () => unknown]> = [
        ["server code: import and spaces", () => isCommonJsServerCode("import" + spaces)],
        ["server code: many imports", () => isCommonJsServerCode("import a\n".repeat(50_000))],
        ["index.html: spaces", () => stripTailwindCdnScript(spaces + "<script")],
        ["index.html: many script tags", () => stripTailwindCdnScript("<script ".repeat(30_000))],
        ["index.html: unfinished bridge", () => upgradeErrorBridge('<script id="zephyre-error-bridge">'.repeat(10_000))],
        ["css: import and spaces", () => normalizeCssForTailwindV4('@import "https://a.b/c"' + spaces + "x")],
        ["react imports: spaces", () => fixReactImports("useState(1); import" + spaces)],
        ["react imports: many", () => fixReactImports("useState(1); " + "import a ".repeat(20_000))],
        ["preview page: many script tags", () => rewriteProxyResponseBody("<script>".repeat(50_000), "text/html", "/p")],
        ["preview page: unfinished tags", () => rewriteProxyResponseBody("<script ".repeat(30_000) + "<head ".repeat(30_000), "text/html", "/p")],
    ];
    it.each(cases)("%s", (_name, run) => {
        const started = performance.now();
        run();
        expect(performance.now() - started).toBeLessThan(1_500);
    });

    it("still tells the two kinds of server code apart", () => {
        expect(isCommonJsServerCode("const e = require('express');\nmodule.exports = e;")).toBe(true);
        expect(isCommonJsServerCode("import express from 'express';\nconsole.log(__dirname)")).toBe(false);
        expect(isCommonJsServerCode("import {\n  a,\n  b\n} from 'x';\nrequire('y')")).toBe(false);
        expect(isCommonJsServerCode("const a = require('a');\nimport('b').then(run)")).toBe(true);
    });

    it("still rewrites every script on a preview page", () => {
        const html = '<head></head><SCRIPT type="module">import a from "/src/a.js"</SCRIPT><p>x</p><script>import b from "/src/b.js"</script>';
        const out = rewriteProxyResponseBody(html, "text/html", "/p");
        expect(out).toContain('"/p/src/a.js"');
        expect(out).toContain('"/p/src/b.js"');
        expect(out).toContain("<p>x</p>");
    });
});

describe("requests that can't be saved or checked", () => {
    beforeEach(() => resetRateLimits());

    it("removes the characters the database refuses, everywhere", async () => {
        const parsed = await parseJsonBodyWithSchema(
            post({ messages: [user("hi", { displayContent: "a\u0000b\ud83d" })], fileData: { files: { "/a\u0000.js": { code: "x\u0000y" } } } }),
            GenAiCodeRequestSchema
        );
        if (!parsed.ok) throw new Error("refused");
        expect(parsed.data.messages?.[0].displayContent).toBe("ab\ufffd");
        expect(parsed.data.fileData?.files).toEqual({ "/a.js": { code: "xy" } });
        const date = new Date(0);
        expect(storable({ date, emoji: "😀", list: ["\u0000"] })).toEqual({ date, emoji: "😀", list: [""] });
    });

    it("refuses a second, unchecked message", async () => {
        const parsed = await parseJsonBodyWithSchema(post({ message: user("hi"), messages: [user("the real one")] }), GenAiCodeRequestSchema);
        expect(parsed.ok).toBe(false);
    });

    it("limits the text of a whole request, not only of each file", async () => {
        const file = { name: "a.txt", type: "text/plain", size: 1, content: "x".repeat(150_000) };
        const send = (count: number) =>
            parseJsonBodyWithSchema(post({ message: user("hi", { attachedFiles: Array(count).fill(file) }), workspaceId: "w" }), GenAiCodeRequestSchema);
        expect(MAX_REQUEST_TEXT_CHARS).toBeGreaterThan(300_002);
        expect((await send(2)).ok).toBe(true);
        expect((await send(3)).ok).toBe(false);
    });

    it("holds at most two bodies per person in memory", async () => {
        const slow = () => new Request("http://localhost", { method: "POST", body: new ReadableStream({ start: () => {} }), duplex: "half" } as RequestInit);
        void readAiBody(slow(), "u1", GenAiCodeRequestSchema);
        void readAiBody(slow(), "u1", GenAiCodeRequestSchema);
        const third = await readAiBody(post({ message: user("hi") }), "u1", GenAiCodeRequestSchema);
        expect(third.ok ? 200 : third.response.status).toBe(429);
        expect((await readAiBody(post({ message: user("hi") }), "u2", GenAiCodeRequestSchema)).ok).toBe(true);
    });
});

it("sign-up only accepts the format that gets checked", async () => {
    const handler = vi.fn(async () => new Response("ok"));
    vi.doMock("@/lib/auth/server", () => ({ auth: { handler } }));
    const { POST } = await import("@/app/api/auth/[...all]/route");
    const res = await POST(
        new Request("http://localhost/api/auth/sign-up/email", {
            method: "POST",
            headers: { "content-type": "application/x-www-form-urlencoded" },
            body: "email=x%40mailinator.com&password=12345678&name=a",
        })
    );
    expect(res.status).toBe(415);
    expect(handler).not.toHaveBeenCalled();
});
