/**
 * Live generation eval. Uses real Gemini (free tier) and, optionally, a real E2B
 * sandbox to compile the result. Every case costs about one Flash request, one
 * Flash-Lite design request and at most one Flash-Lite repair.
 *
 *   npm run eval                                   # 2 cases, no sandbox
 *   EVAL_CASES=kanban,bookstore EVAL_SANDBOX=1 npm run eval
 *   EVAL_CASES=all npm run eval                    # all 12 (uses ~12 Flash requests)
 *   EVAL_FROM_DUMP=1 EVAL_SANDBOX=1 EVAL_CASES=kanban npm run eval   # re-check saved output, no Gemini calls
 *
 * Results are written to evals/results/<timestamp>.json.
 */
import { describe, it, expect, afterAll } from "vitest";
import fs from "node:fs";
import path from "node:path";
import { GoogleGenAI, ThinkingLevel } from "@google/genai";
import { findProblems, withRunningApp } from "./browser";
import { EVAL_CASES, type EvalCase } from "./cases";
import { runDeterministicChecks, scoreChecks, type CheckResult } from "./checks";
import {
    DEFAULT_ARCHITECT_GEMINI_MODEL,
    DEFAULT_GEMINI_MODEL,
    generateGeminiContentWithFallback,
    streamGeminiWithFallback,
    type ModelAttempt,
} from "@/lib/gemini-client";
import { formatDesignSpecForPrompt, generateDesignSpec } from "@/lib/design-architect";
import { GENERATE_SYSTEM_PROMPT_V2, PROMPT_VERSION } from "@/lib/prompts-v2";
import { applyProtocolChanges, looksLikeTaggedOutput, parseTaggedOutput } from "@/lib/llm-protocol";
import { applyPatch, canAcceptPartialLlmFiles, normalizeFilePaths } from "@/lib/ai-json-parser";
import { canonicalizeWorkspacePath } from "@/lib/workspace-paths";
import { inferMissingDependencies, verifyAndSelfHealWorkspaceFiles } from "@/lib/generation-pipeline";
import { validateDependencies } from "@/lib/npm-validator";
import { STARTER_KIT_FILES } from "@/lib/starter-kit";

const apiKey = process.env.GEMINI_API_KEY;
const selected = (process.env.EVAL_CASES || "florist-landing,kanban").split(",").map((s) => s.trim());
const cases: EvalCase[] = selected.includes("all") ? EVAL_CASES : EVAL_CASES.filter((c) => selected.includes(c.id));
const useSandbox = process.env.EVAL_SANDBOX === "1" && Boolean(process.env.E2B_SANDBOX_API_KEY || process.env.E2B_API_KEY);
const useJudge = process.env.EVAL_JUDGE === "1";
const fromDump = process.env.EVAL_FROM_DUMP === "1";
const dumpPath = (id: string) => path.resolve("evals/results/files", `${id}.json`);

interface CaseReport {
    id: string;
    promptVersion: string;
    model?: string;
    attempts?: ModelAttempt[];
    ok: boolean;
    error?: string;
    timings: Record<string, number>;
    outputTokens?: number;
    thoughtTokens?: number;
    protocolUsed?: "tags" | "json";
    truncatedPath?: string;
    failedEdits?: number;
    /** Kit files the model wrote itself (wasted output). */
    kitRewrites?: number;
    autofixes?: number;
    verifyTouched?: boolean;
    files?: number;
    checks?: CheckResult[];
    score?: number;
    sandbox?: { install: boolean; build: boolean; dev: boolean; api: boolean; served?: boolean; warm?: boolean; log?: string; ms: Record<string, number> };
    judge?: Record<string, number> & { notes?: string };
    /** What a visitor would notice, with pictures in evals/results/shots. */
    problems?: string[];
}

const reports: CaseReport[] = [];

afterAll(() => {
    if (reports.length === 0) return;
    const dir = path.resolve("evals/results");
    fs.mkdirSync(dir, { recursive: true });
    const file = path.join(dir, `${new Date().toISOString().replace(/[:.]/g, "-")}.json`);
    fs.writeFileSync(file, JSON.stringify({ promptVersion: PROMPT_VERSION, reports }, null, 2));
    const table = reports.map((r) => ({
        case: r.id,
        ok: r.ok,
        score: r.score,
        model: r.model,
        totalS: r.timings.total ? +(r.timings.total / 1000).toFixed(1) : undefined,
        firstTokenS: r.timings.firstToken ? +(r.timings.firstToken / 1000).toFixed(1) : undefined,
        tokens: r.outputTokens,
        kitRewrites: r.kitRewrites,
        build: r.sandbox ? r.sandbox.build : "skipped",
        failed: r.checks?.filter((c) => !c.pass).map((c) => c.id).join(",") || r.error,
    }));
    console.table(table);
    console.log(`Eval report: ${file}`);
});


async function compileInSandbox(files: Record<string, { code: string }>, dependencies: Record<string, string>, title: string) {
    const { createE2bSandbox, writeFilesToSandbox, startSandboxApp, killE2bSandbox, prewarmSandboxBase } = await import("@/lib/e2b-client");
    const ms: Record<string, number> = {};
    let t = Date.now();
    const sandbox = await createE2bSandbox(10 * 60_000, "eval");
    ms.create = Date.now() - t;
    const result = { install: false, build: false, dev: false, api: false, served: false, warm: false, log: "", ms };
    try {
        if (process.env.EVAL_WARM !== "0") {
            t = Date.now();
            result.warm = (await prewarmSandboxBase(sandbox)).serversWarm;
            ms.prewarm = Date.now() - t;
        }
        t = Date.now();
        const { stack, needsNpmInstall } = await writeFilesToSandbox(sandbox, { files, dependencies, title });
        ms.write = Date.now() - t;
        t = Date.now();
        try {
            await startSandboxApp(sandbox, stack, "/home/user/app", { needsNpmInstall });
            result.install = true;
            result.dev = true;
        } catch (err) {
            result.log += `dev: ${(err as Error).message.slice(0, 400)}\n`;
        }
        ms.boot = Date.now() - t;
        // The dev server must serve the real App, not the warm placeholder.
        const served = await sandbox.commands
            .run("curl -s http://127.0.0.1:3000/src/App.jsx | head -c 200000", { timeoutMs: 20_000 })
            .catch((e: Error) => ({ exitCode: 1, stdout: e.message }));
        result.served = served.exitCode === 0 && !served.stdout.includes("Preparing preview") && served.stdout.length > 500;
        if (!result.served) result.log += `served: ${served.stdout.slice(0, 300)}\n`;
        t = Date.now();
        const build = await sandbox.commands
            .run("cd /home/user/app && ./node_modules/.bin/vite build --logLevel error --outDir /tmp/eval-dist 2>&1 | tail -n 25", { timeoutMs: 180_000 })
            .catch((e: Error) => ({ exitCode: 1, stdout: e.message }));
        ms.build = Date.now() - t;
        result.build = build.exitCode === 0 && !/error/i.test(build.stdout);
        if (!result.build) result.log += `build: ${build.stdout.slice(-1200)}\n`;
        if (files["/server.js"]) {
            let collection = "health";
            try {
                const seed = JSON.parse(files["/src/data/seed.json"]?.code ?? "{}") as Record<string, unknown>;
                collection = Object.keys(seed).find((k) => Array.isArray(seed[k]) && (seed[k] as unknown[]).length > 0) ?? "health";
            } catch {}
            const api = await sandbox.commands
                .run(`for i in $(seq 1 20); do out=$(curl -sf http://127.0.0.1:3001/api/${collection}) && [ "$out" != "[]" ] && echo "$out" | head -c 200 && exit 0; sleep 0.5; done; tail -n 20 /tmp/backend.log; exit 1`, { timeoutMs: 20_000 })
                .catch((e: Error) => ({ exitCode: 1, stdout: e.message }));
            result.api = api.exitCode === 0;
            if (!result.api) result.log += `api: ${api.stdout.slice(-600)}\n`;
        } else {
            result.api = true;
        }
    } finally {
        await killE2bSandbox(sandbox.sandboxId).catch(() => false);
    }
    return result;
}

async function judge(ai: GoogleGenAI, prompt: string, files: Record<string, { code: string }>) {
    const app = files["/src/App.jsx"]?.code ?? "";
    const css = files["/src/index.css"]?.code ?? "";
    const res = await generateGeminiContentWithFallback({
        client: ai.models,
        preferredModel: DEFAULT_ARCHITECT_GEMINI_MODEL,
        contents: [
            {
                role: "user",
                parts: [
                    {
                        text: `Rate this generated web app for the request "${prompt}". Score 1-10 each: relevance, visual_design, completeness, code_quality. Reply as JSON {"relevance":n,"visual_design":n,"completeness":n,"code_quality":n,"notes":"one sentence"}.\n\n/src/index.css:\n${css.slice(0, 6000)}\n\n/src/App.jsx:\n${app.slice(0, 20000)}`,
                    },
                ],
            },
        ],
        config: { temperature: 0, maxOutputTokens: 1024, responseMimeType: "application/json" },
    });
    return JSON.parse(res.text || "{}") as Record<string, number> & { notes?: string };
}

describe.skipIf(!fromDump || cases.length === 0)("saved output re-check", () => {
    for (const testCase of cases) {
        it.skipIf(!fs.existsSync(dumpPath(testCase.id)))(`re-checks ${testCase.id}`, async () => {
            const files = JSON.parse(fs.readFileSync(dumpPath(testCase.id), "utf8")) as Record<string, { code: string }>;
            const checks = runDeterministicChecks(files, testCase);
            const report: CaseReport = { id: testCase.id, promptVersion: "dump", ok: false, timings: {}, checks, score: scoreChecks(checks) };
            reports.push(report);
            let deps: Record<string, string> = {};
            try {
                deps = (JSON.parse(files["/package.json"]?.code ?? "{}") as { dependencies?: Record<string, string> }).dependencies ?? {};
            } catch {}
            if (useSandbox) report.sandbox = await compileInSandbox(files, deps, testCase.id);
            if (useJudge && apiKey) {
                report.judge = await judge(new GoogleGenAI({ apiKey }), testCase.prompt, files).catch((e: Error) => ({ notes: `judge failed: ${e.message.slice(0, 120)}` }) as CaseReport["judge"]);
            }
            report.ok = !report.sandbox || (report.sandbox.build && report.sandbox.dev && report.sandbox.api && report.sandbox.served !== false);
            expect(report.ok).toBe(true);
        });
    }
});

describe.skipIf(!apiKey || cases.length === 0 || fromDump)("live generation eval", () => {
    const ai = new GoogleGenAI({ apiKey: apiKey! });

    for (const testCase of cases) {
        it(`generates ${testCase.id}`, async () => {
            const report: CaseReport = { id: testCase.id, promptVersion: PROMPT_VERSION, ok: false, timings: {} };
            reports.push(report);
            const started = Date.now();
            try {
                let t = Date.now();
                const design = await generateDesignSpec({ client: ai.models, prompt: testCase.prompt });
                report.timings.design = Date.now() - t;
                const designGuidance = design ? formatDesignSpecForPrompt(design) : undefined;

                t = Date.now();
                let firstTokenAt = 0;
                const accept = (text: string) => {
                    let ok = false;
                    try {
                        const files = looksLikeTaggedOutput(text) ? parseTaggedOutput(text).files : undefined;
                        ok = canAcceptPartialLlmFiles(files, { isFinishedAnswer: /<\/summary>\s*$/.test(text) });
                    } catch {}
                    // Keep rejected answers: "incomplete output" says nothing without the text.
                    if (!ok && text.trim()) {
                        fs.mkdirSync("evals/results/rejected", { recursive: true });
                        fs.writeFileSync(`evals/results/rejected/${testCase.id}-${Math.round((Date.now() - started) / 1000)}s.txt`, text);
                    }
                    return ok;
                };
                const gen = await streamGeminiWithFallback({
                    client: ai.models,
                    preferredModel: process.env.GEMINI_MODEL || DEFAULT_GEMINI_MODEL,
                    contents: [{ role: "user", parts: [{ text: testCase.prompt }] }],
                    config: {
                        systemInstruction: designGuidance ? `${GENERATE_SYSTEM_PROMPT_V2}\n\n${designGuidance}` : GENERATE_SYSTEM_PROMPT_V2,
                        temperature: 0.7,
                        maxOutputTokens: 65536,
                        thinkingConfig: { includeThoughts: true, thinkingLevel: ThinkingLevel[(process.env.EVAL_THINKING as "LOW") || "MEDIUM"] },
                    },
                    onAttempt: (attempt) => (report.attempts ??= []).push(attempt),
                    onTextChunk: () => {
                        if (!firstTokenAt) firstTokenAt = Date.now();
                    },
                    onThoughtLabel: () => {
                        if (!firstTokenAt) firstTokenAt = Date.now();
                    },
                    canRecoverPartial: accept,
                    validateCompletedText: accept,
                });
                report.timings.generate = Date.now() - t;
                report.timings.firstToken = firstTokenAt ? firstTokenAt - t : 0;
                report.model = gen.modelUsed;
                report.outputTokens = gen.usage?.responseTokenCount;
                report.thoughtTokens = gen.usage?.thoughtsTokenCount;
                report.protocolUsed = looksLikeTaggedOutput(gen.text) ? "tags" : "json";
                expect(report.protocolUsed).toBe("tags");

                const parsed = parseTaggedOutput(gen.text);
                report.truncatedPath = parsed.truncatedPath;
                const applied = applyProtocolChanges({}, parsed, applyPatch, canonicalizeWorkspacePath);
                const merged = normalizeFilePaths(applied.files);
                report.failedEdits = applied.failedEdits.length;
                report.kitRewrites = Object.keys(merged).filter(
                    (p) => p in STARTER_KIT_FILES && p !== "/src/data/seed.json"
                ).length;

                t = Date.now();
                const declared = await validateDependencies(parsed.dependencies ?? {});
                const inferred = await inferMissingDependencies(merged, declared);
                report.timings.deps = Date.now() - t;

                t = Date.now();
                let autofixes = 0;
                let touched = false;
                const healed = await verifyAndSelfHealWorkspaceFiles({
                    aiModels: ai.models,
                    preferredModel: gen.modelUsed,
                    files: merged,
                    dependencies: { ...inferred, ...declared },
                    title: parsed.title || "Eval App",
                    designSpec: design,
                    fonts: { request: testCase.prompt },
                    designGuidance,
                    userPrompt: testCase.prompt,
                    requireCompleteApp: true,
                    contextLabel: `eval:${testCase.id}`,
                    protocol: "tags",
                    repairModel: DEFAULT_ARCHITECT_GEMINI_MODEL,
                    isNewApp: true,
                    onAutofix: (changes) => {
                        autofixes += changes.length;
                    },
                    onRepairedFile: () => {
                        touched = true;
                    },
                });
                report.timings.verify = Date.now() - t;
                report.autofixes = autofixes;
                report.verifyTouched = touched;
                report.files = Object.keys(healed.files).length;
                report.timings.total = Date.now() - started;

                const dumpDir = path.resolve("evals/results/files");
                fs.mkdirSync(dumpDir, { recursive: true });
                fs.writeFileSync(path.join(dumpDir, `${testCase.id}.json`), JSON.stringify(healed.files, null, 1));
                report.checks = runDeterministicChecks(healed.files, testCase);
                report.score = scoreChecks(report.checks);

                if (useSandbox) {
                    const app = { files: healed.files, dependencies: healed.dependencies, title: parsed.title || "Eval App" };
                    report.sandbox = await compileInSandbox(app.files, app.dependencies, app.title);
                    report.problems = await withRunningApp(app, (page, url) => findProblems(page, url, path.resolve("evals/results/shots", testCase.id)));
                }
                if (useJudge) {
                    report.judge = await judge(ai, testCase.prompt, healed.files).catch(() => undefined);
                }
                report.ok =
                    !healed.hasCriticalRootStub &&
                    healed.syntaxErrors.length === 0 &&
                    (!report.sandbox || report.sandbox.build) &&
                    !report.problems?.length;
            } catch (err) {
                report.error = (err as Error).message.slice(0, 500);
                report.timings.total ??= Date.now() - started;
                throw err;
            }
            expect(report.ok).toBe(true);
        });
    }
});
