import { describe, it, expect, beforeEach } from "vitest";
import {
    allModelsDailyExhausted,
    earliestModelRecovery,
    getModelCooldown,
    isDailyQuotaMessage,
    msUntilPacificMidnight,
    orderModelsByAvailability,
    parseRetryDelayMs,
    recordModelOverloaded,
    recordModelQuotaError,
    recordModelSuccess,
    recordModelUnavailable,
    resetModelCooldowns,
} from "@/lib/gemini-quota";
import {
    formatUserFacingGeminiError,
    getGeminiCandidateModels,
    ACTIVE_GEMINI_STREAM_MODELS,
    ACTIVE_GEMINI_UNARY_FALLBACK_MODELS,
} from "@/lib/gemini-client";

const DAILY_429 =
    '{"error":{"code":429,"message":"You exceeded your current quota","status":"RESOURCE_EXHAUSTED","details":[{"violations":[{"quotaId":"GenerateRequestsPerDayPerProjectPerModel-FreeTier"}]}]}}';
const MINUTE_429 =
    '{"error":{"code":429,"status":"RESOURCE_EXHAUSTED","details":[{"quotaId":"GenerateRequestsPerMinutePerProjectPerModel-FreeTier"},{"@type":"type.googleapis.com/google.rpc.RetryInfo","retryDelay":"23s"}]}}';

describe("gemini quota memory", () => {
    beforeEach(() => resetModelCooldowns());

    it("distinguishes daily from per-minute quota errors", () => {
        expect(isDailyQuotaMessage(DAILY_429)).toBe(true);
        expect(isDailyQuotaMessage(MINUTE_429)).toBe(false);
        expect(parseRetryDelayMs(MINUTE_429)).toBe(23_000);
        expect(parseRetryDelayMs("no hint here")).toBeNull();
    });

    it("computes time until Pacific midnight within one day", () => {
        const ms = msUntilPacificMidnight(Date.UTC(2026, 11, 24, 20, 0, 0)); // 12:00 PST
        expect(ms).toBe(12 * 3600 * 1000);
        expect(msUntilPacificMidnight()).toBeLessThanOrEqual(24 * 3600 * 1000);
    });

    it("daily quota cools a model until midnight; minute quota uses the retry hint", () => {
        const now = Date.UTC(2026, 11, 24, 20, 0, 0);
        expect(recordModelQuotaError("m-day", DAILY_429, now)).toBe("daily_quota");
        expect(recordModelQuotaError("m-min", MINUTE_429, now)).toBe("minute_quota");
        expect(getModelCooldown("m-day", now)?.until).toBe(now + 12 * 3600 * 1000);
        expect(getModelCooldown("m-min", now)?.until).toBe(now + 23_000);
        expect(getModelCooldown("m-min", now + 23_001)).toBeNull();
    });

    it("orders healthy models first and keeps cooling ones as a last resort", () => {
        const now = 1_000_000;
        recordModelUnavailable("a", now);
        recordModelOverloaded("c", now);
        expect(orderModelsByAvailability(["a", "b", "c", "d"], now)).toEqual(["b", "d", "c", "a"]);
        recordModelSuccess("a");
        expect(orderModelsByAvailability(["a", "b"], now)).toEqual(["a", "b"]);
    });

    it("overloaded never shortens a longer existing cooldown", () => {
        const now = Date.UTC(2026, 11, 24, 20, 0, 0);
        recordModelQuotaError("m", DAILY_429, now);
        recordModelOverloaded("m", now);
        expect(getModelCooldown("m", now)?.reason).toBe("daily_quota");
    });

    it("reports when every model is out for the day", () => {
        const now = Date.UTC(2026, 11, 24, 20, 0, 0);
        recordModelQuotaError("x", DAILY_429, now);
        expect(allModelsDailyExhausted(["x", "y"], now)).toBe(false);
        recordModelQuotaError("y", DAILY_429, now);
        expect(allModelsDailyExhausted(["x", "y"], now)).toBe(true);
        expect(earliestModelRecovery(["x", "y"], now)).toBe(now + 12 * 3600 * 1000);
    });

    it("candidate list skips exhausted models and the user message names the reset", () => {
        const [first, second] = ACTIVE_GEMINI_STREAM_MODELS;
        recordModelQuotaError(first, DAILY_429);
        expect(getGeminiCandidateModels(first)[0]).toBe(second);

        for (const m of [...ACTIVE_GEMINI_STREAM_MODELS, ...ACTIVE_GEMINI_UNARY_FALLBACK_MODELS]) {
            recordModelQuotaError(m, DAILY_429);
        }
        const msg = formatUserFacingGeminiError({ status: 429, message: DAILY_429 });
        expect(msg).toMatch(/midnight Pacific/);
        expect(msg).toMatch(/not charged/);
    });
});
