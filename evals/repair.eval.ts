/**
 * Breaks a finished app, lets the preview report the crash and repairs it the way the workspace does by itself:
 * one report, one answer of the light model. Two AI requests the first time, none after that.
 *
 *   npm run eval -- repair
 */
import fs from "node:fs";
import path from "node:path";
import { GoogleGenAI } from "@google/genai";
import type { Page } from "playwright";
import { describe, it } from "vitest";
import { askOnce } from "./answers";
import { findProblems, withRunningApp } from "./browser";
import { applyPatch, normalizeFilePaths } from "@/lib/ai-json-parser";
import { repairWait } from "@/lib/auto-repair";
import { buildErrorFixPrompt, parseRawError, type ErrorInfo } from "@/lib/error-fixer";
import { DEFAULT_ARCHITECT_GEMINI_MODEL } from "@/lib/gemini-client";
import { applyProtocolChanges, parseTaggedOutput } from "@/lib/llm-protocol";
import { FIX_SYSTEM_PROMPT_V2, formatProjectContext } from "@/lib/prompts-v2";
import { canonicalizeWorkspacePath } from "@/lib/workspace-paths";

const CASES = [
    { id: "crash-while-drawing", app: "kanban", file: "/src/App.jsx", from: /return \(\s*</, to: (code: string) => `const total = board.columns.length;\n  ${code}` },
    { id: "missing-file", app: "portfolio", file: "/src/App.jsx", from: /import \{ About \} from "\.\/pages\/About";?/, to: () => 'import { About } from "./pages/AboutMe";' },
];

/** The last crash that the preview told the workspace about. */
async function crashOf(page: Page, url: string): Promise<ErrorInfo | null> {
    await page.addInitScript(() => {
        window.addEventListener("message", ({ data }) => {
            if (data?.source === "zephyre-preview-error") (window as unknown as { crash: unknown }).crash = data;
        });
    });
    await page.goto(url, { waitUntil: "domcontentloaded", timeout: 45_000 });
    await page.waitForTimeout(6_000);
    const data = await page.evaluate(() => (window as unknown as { crash?: unknown }).crash ?? null);
    return data ? parseRawError(data) : null;
}

const appFile = (id: string) => path.resolve("evals/results/files", `${id}.json`);

describe.skipIf(!process.env.GEMINI_API_KEY)("crashed apps", () => {
    const ai = new GoogleGenAI({ apiKey: process.env.GEMINI_API_KEY! });

    for (const crash of CASES) {
        it.skipIf(!fs.existsSync(appFile(crash.app)))(crash.id, { concurrent: true }, async ({ expect }) => {
            const files = JSON.parse(fs.readFileSync(appFile(crash.app), "utf8")) as Record<string, { code: string }>;
            const { dependencies } = JSON.parse(files["/package.json"].code) as { dependencies: Record<string, string> };
            const broken = files[crash.file].code.replace(crash.from, crash.to);
            expect(broken).not.toBe(files[crash.file].code);
            const project = { files: { ...files, [crash.file]: { code: broken } }, dependencies, title: crash.app };

            const error = await withRunningApp(project, crashOf);
            expect(repairWait(error, project)).not.toBeNull();

            const prompt = buildErrorFixPrompt(error, project);
            const answer = await askOnce(ai, {
                preferredModel: DEFAULT_ARCHITECT_GEMINI_MODEL,
                contents: [{ role: "user", parts: [{ text: `${prompt}\n\n${formatProjectContext(project, prompt).text}` }] }],
                config: { systemInstruction: FIX_SYSTEM_PROMPT_V2, temperature: 0.2, maxOutputTokens: 65536, thinkingConfig: { includeThoughts: true } },
            });
            const applied = applyProtocolChanges(project.files, parseTaggedOutput(answer.text), applyPatch, canonicalizeWorkspacePath);
            const repaired = { ...project, files: normalizeFilePaths(applied.files) };
            const problems = await withRunningApp(repaired, (page, url) => findProblems(page, url, path.resolve("evals/results/shots", crash.id)));
            console.log(
                `${crash.id}: "${error?.message.split("\n")[0].slice(0, 120)}", ${answer.cached ? "saved answer" : "asked"} ${answer.modelUsed}, ` +
                    `${(answer.ms / 1000).toFixed(1)}s, ${applied.failedEdits.length} edits missed, problems ${JSON.stringify(problems)}`
            );
            expect(problems).toEqual([]);
        });
    }
});
