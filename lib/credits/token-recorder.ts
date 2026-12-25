import { AsyncLocalStorage } from "node:async_hooks";

/**
 * Collects what each AI call used. Model calls happen deep inside the pipeline, so the
 * collector travels with the async context instead of through every function signature.
 */
export type UsageStage = "architect" | "generate" | "repair" | "agent" | "research" | "audit";

export interface TokenUsageRow {
    stage: UsageStage;
    model: string;
    inputTokens: number;
    cachedTokens: number;
    thinkingTokens: number;
    outputTokens: number;
}

interface GeminiTokenCounts {
    promptTokenCount?: number;
    cachedContentTokenCount?: number;
    thoughtsTokenCount?: number;
    candidatesTokenCount?: number;
}

const storage = new AsyncLocalStorage<TokenUsageRow[]>();

export function collectTokens<T>(rows: TokenUsageRow[], work: () => Promise<T>): Promise<T> {
    return storage.run(rows, work);
}

/** Called by the Gemini client. Does nothing when nobody is collecting. */
export function recordTokens(stage: UsageStage, model: string, tokens: GeminiTokenCounts | null | undefined): void {
    const rows = storage.getStore();
    if (!rows || !tokens) return;
    rows.push({
        stage,
        model,
        inputTokens: tokens.promptTokenCount ?? 0,
        cachedTokens: tokens.cachedContentTokenCount ?? 0,
        thinkingTokens: tokens.thoughtsTokenCount ?? 0,
        outputTokens: tokens.candidatesTokenCount ?? 0,
    });
}
