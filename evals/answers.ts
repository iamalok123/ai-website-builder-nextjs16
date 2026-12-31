import fs from "node:fs";
import path from "node:path";
import { createHash } from "node:crypto";
import type { GoogleGenAI } from "@google/genai";
import { streamGeminiWithFallback, type ModelAttempt } from "@/lib/gemini-client";

const DIR = path.resolve("evals/results/answers");

interface Question {
    preferredModel: string;
    contents: Parameters<typeof streamGeminiWithFallback>[0]["contents"];
    config: Parameters<typeof streamGeminiWithFallback>[0]["config"];
}
export interface Answer {
    text: string;
    modelUsed: string;
    attempts: ModelAttempt[];
    firstWordMs: number;
    ms: number;
    cached?: boolean;
}

/**
 * Asks once. The same question, down to the last letter of the instructions, is answered from disk after
 * that, so checks can be repeated all day without using up the daily limit. EVAL_FRESH=1 asks again.
 */
export async function askOnce(ai: GoogleGenAI, question: Question): Promise<Answer> {
    const file = path.join(DIR, `${createHash("sha256").update(JSON.stringify(question)).digest("hex").slice(0, 24)}.json`);
    if (process.env.EVAL_FRESH !== "1" && fs.existsSync(file)) return { ...JSON.parse(fs.readFileSync(file, "utf8")), cached: true };
    const attempts: ModelAttempt[] = [];
    const started = Date.now();
    let firstWordMs = 0;
    const heard = () => (firstWordMs ||= Date.now() - started);
    const { text, modelUsed } = await streamGeminiWithFallback({
        client: ai.models,
        ...question,
        onAttempt: (attempt) => attempts.push(attempt),
        onTextChunk: heard,
        onThoughtLabel: heard,
    });
    const answer: Answer = { text, modelUsed, attempts, firstWordMs, ms: Date.now() - started };
    fs.mkdirSync(DIR, { recursive: true });
    fs.writeFileSync(file, JSON.stringify(answer));
    return answer;
}
