/**
 * Changes to finished apps, checked by using the running app in a real browser.
 *
 *   npm run eval -- followup                                 # all changes
 *   EVAL_CASES=kanban-search npm run eval -- followup        # one of them
 *
 * Starts from apps that `npm run eval` saved. A change costs one AI request the first time and none after
 * that, until the prompt or the app changes. Needs GEMINI_API_KEY and E2B_API_KEY.
 */
import fs from "node:fs";
import path from "node:path";
import { GoogleGenAI } from "@google/genai";
import type { Page } from "playwright";
import { describe, it } from "vitest";
import { askOnce } from "./answers";
import { findProblems, withRunningApp } from "./browser";
import { applyPatch, normalizeFilePaths } from "@/lib/ai-json-parser";
import { DEFAULT_ARCHITECT_GEMINI_MODEL, DEFAULT_GEMINI_MODEL } from "@/lib/gemini-client";
import { inferMissingDependencies, verifyAndSelfHealWorkspaceFiles } from "@/lib/generation-pipeline";
import { applyProtocolChanges, parseTaggedOutput } from "@/lib/llm-protocol";
import { FOLLOWUP_SYSTEM_PROMPT_V2, formatProjectContext, isSmallEditRequest } from "@/lib/prompts-v2";
import { canonicalizeWorkspacePath } from "@/lib/workspace-paths";

interface ChangeCase {
    id: string;
    app: string;
    request: string;
    /** Proves in the running app that the change is there and works. */
    works: (page: Page) => Promise<void>;
    /** Words that were on the first page before and must still be. */
    keeps: RegExp[];
}

/** Tries until it is true. Vitest's own polling only works inside a single test. */
async function until(what: string, check: () => Promise<boolean>): Promise<void> {
    for (let i = 0; i < 40; i++) {
        if (await check().catch(() => false)) return;
        await new Promise((resolve) => setTimeout(resolve, 200));
    }
    throw new Error(`Never happened: ${what}`);
}
const textOf = (page: Page) => page.locator("#root").innerText();

const CASES: ChangeCase[] = [
    {
        id: "kanban-search",
        app: "kanban",
        request: "Add a search box above the board that filters the tasks by title while I type.",
        keeps: [/in progress/i, /done/i],
        works: async (page) => {
            const before = await textOf(page);
            await page.locator('input[type="search"], input[placeholder*="earch" i], input[aria-label*="earch" i]').first().fill("zzzzzz");
            await until("the board gets emptier", async () => (await textOf(page)).length < before.length - 40);
        },
    },
    {
        id: "portfolio-faq",
        app: "portfolio",
        request: "Add a page with frequently asked questions about working with me and link to it in the navigation.",
        keeps: [/contact/i, /about/i],
        works: async (page) => {
            await page.locator("header a, nav a").filter({ hasText: /faq|questions/i }).first().click();
            await until("a page about questions", async () => ((await textOf(page)).match(/\?/g) ?? []).length >= 3);
        },
    },
    {
        id: "pricing-yearly",
        app: "saas-pricing",
        request: "Add a switch between monthly and yearly prices to the pricing section. Yearly is 20% cheaper.",
        keeps: [/pricing/i],
        works: async (page) => {
            const prices = async () => ((await page.locator("#root").innerText()).match(/\$[\d,.]+/g) ?? []).join(" ");
            const before = await prices();
            const control = page.getByRole("switch").or(page.getByRole("tab", { name: /year|annual/i })).or(page.getByRole("radio", { name: /year|annual/i })).or(page.getByRole("button", { name: /year|annual/i }));
            await control.first().click();
            await until("other prices", async () => (await prices()) !== before);
        },
    },
    {
        id: "habit-wording",
        app: "habit-tracker",
        request: 'Change the main heading to "My daily habits"',
        keeps: [/streak/i],
        works: (page) => until("the new heading", async () => /my daily habits/i.test(await textOf(page))),
    },
];

const chosen = process.env.EVAL_CASES?.split(",").map((id) => id.trim());
const appFile = (id: string) => path.resolve("evals/results/files", `${id}.json`);

describe.skipIf(!process.env.GEMINI_API_KEY)("changes to finished apps", () => {
    const ai = new GoogleGenAI({ apiKey: process.env.GEMINI_API_KEY! });

    for (const change of CASES.filter(({ id }) => !chosen || chosen.includes(id))) {
        it.skipIf(!fs.existsSync(appFile(change.app)))(change.id, { concurrent: true }, async ({ expect }) => {
            const before = JSON.parse(fs.readFileSync(appFile(change.app), "utf8")) as Record<string, { code: string }>;
            const dependencies = (JSON.parse(before["/package.json"].code) as { dependencies: Record<string, string> }).dependencies;
            const project = { files: before, dependencies, title: change.app };

            const answer = await askOnce(ai, {
                preferredModel: isSmallEditRequest(change.request, true) ? DEFAULT_ARCHITECT_GEMINI_MODEL : DEFAULT_GEMINI_MODEL,
                contents: [{ role: "user", parts: [{ text: `${change.request}\n\n${formatProjectContext(project, change.request).text}` }] }],
                config: { systemInstruction: FOLLOWUP_SYSTEM_PROMPT_V2, temperature: 0.7, maxOutputTokens: 65536, thinkingConfig: { includeThoughts: true } },
            });
            console.log(
                `${change.id}: ${answer.cached ? "saved answer" : "asked"}, first word ${(answer.firstWordMs / 1000).toFixed(1)}s, all ${(answer.ms / 1000).toFixed(1)}s, ` +
                    answer.attempts.map((a) => `${a.model} ${a.outcome} ${(a.ms / 1000).toFixed(1)}s`).join(" > ")
            );
            const parsed = parseTaggedOutput(answer.text);
            const applied = applyProtocolChanges(before, parsed, applyPatch, canonicalizeWorkspacePath);
            const files = normalizeFilePaths(applied.files);
            const healed = await verifyAndSelfHealWorkspaceFiles({
                aiModels: ai.models,
                preferredModel: answer.modelUsed,
                files,
                dependencies: { ...(await inferMissingDependencies(files, dependencies)), ...dependencies },
                title: change.app,
                fonts: { request: change.request, before },
                userPrompt: change.request,
                contextLabel: `eval:${change.id}`,
                protocol: "tags",
                repairModel: DEFAULT_ARCHITECT_GEMINI_MODEL,
                extraIssues: applied.failedEdits.map(({ path }) => ({ path, message: "An edit did not match this file. Apply the intended change." })),
            });

            const result = await withRunningApp({ ...project, files: healed.files, dependencies: healed.dependencies }, async (page, url) => {
                const problems = await findProblems(page, url, path.resolve("evals/results/shots", change.id));
                const text = await page.locator("#root").innerText();
                const lost = change.keeps.filter((word) => !word.test(text)).map(String);
                const failure = await change.works(page).then(() => null, (error: Error) => error.message.slice(0, 300));
                await page.screenshot({ path: path.resolve("evals/results/shots", `${change.id}-after.png`) });
                return { problems, lost, failure };
            });
            console.log(`${change.id}: ${applied.failedEdits.length} edits missed, ${JSON.stringify(result)}`);
            expect(result).toEqual({ problems: [], lost: [], failure: null });
        });
    }
});
