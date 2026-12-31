/**
 * In-process memory of which Gemini models are currently unusable, so requests
 * skip models that already returned 429/404 instead of paying a round trip
 * (and, for per-minute limits, burning more of the budget) on every request.
 *
 * Free-tier Gemini quotas are per model and per project, and daily quotas reset
 * at midnight Pacific time. Render runs a single instance, so process memory is
 * a sufficient store; a restart just forgets and re-learns.
 */

export type ModelCooldownReason = "daily_quota" | "minute_quota" | "unavailable" | "overloaded" | "stalled";

interface CooldownEntry {
    until: number;
    reason: ModelCooldownReason;
}

const cooldowns = new Map<string, CooldownEntry>();
const stalls = new Map<string, { count: number; at: number }>();

const MINUTE_QUOTA_DEFAULT_MS = 60_000;
const UNAVAILABLE_COOLDOWN_MS = 6 * 60 * 60 * 1000;
const OVERLOADED_COOLDOWN_MS = 20_000;
/** Pauses after a model gave no answer once, twice, and more often. */
const STALLED_COOLDOWNS_MS = [2 * 60_000, 5 * 60_000, 15 * 60_000];
const STALL_MEMORY_MS = 60 * 60_000;
const MAX_RETRY_DELAY_MS = 10 * 60 * 1000;

/** Milliseconds until the next midnight in America/Los_Angeles (Gemini daily quota reset). */
export function msUntilPacificMidnight(now = Date.now()): number {
    const parts = new Intl.DateTimeFormat("en-US", {
        timeZone: "America/Los_Angeles",
        hour: "2-digit",
        minute: "2-digit",
        second: "2-digit",
        hourCycle: "h23",
    }).formatToParts(new Date(now));
    const get = (type: string) => Number(parts.find((p) => p.type === type)?.value ?? 0);
    const elapsedSeconds = get("hour") * 3600 + get("minute") * 60 + get("second");
    const remaining = 24 * 3600 - elapsedSeconds;
    return Math.max(60_000, remaining * 1000);
}

/** Reads Google's `retryDelay: "23s"` hint from an error message, if present. */
export function parseRetryDelayMs(message: string): number | null {
    const match = message.match(/retry[_ ]?delay"?\s*[:=]\s*"?(\d+(?:\.\d+)?)s/i) ??
        message.match(/retry in (\d+(?:\.\d+)?)\s*s/i);
    if (!match) return null;
    const ms = Math.round(Number(match[1]) * 1000);
    return Number.isFinite(ms) && ms > 0 ? Math.min(ms, MAX_RETRY_DELAY_MS) : null;
}

/** True when a 429 message describes a per-day quota rather than a per-minute one. */
export function isDailyQuotaMessage(message: string): boolean {
    return /per[_ ]?day|PerDay|daily|RPD/i.test(message);
}

export function recordModelQuotaError(model: string, message: string, now = Date.now()): ModelCooldownReason {
    if (isDailyQuotaMessage(message)) {
        cooldowns.set(model, { until: now + msUntilPacificMidnight(now), reason: "daily_quota" });
        return "daily_quota";
    }
    const delay = parseRetryDelayMs(message) ?? MINUTE_QUOTA_DEFAULT_MS;
    cooldowns.set(model, { until: now + delay, reason: "minute_quota" });
    return "minute_quota";
}

export function recordModelUnavailable(model: string, now = Date.now()): void {
    cooldowns.set(model, { until: now + UNAVAILABLE_COOLDOWN_MS, reason: "unavailable" });
}

export function recordModelOverloaded(model: string, now = Date.now()): void {
    const existing = cooldowns.get(model);
    if (existing && existing.until > now + OVERLOADED_COOLDOWN_MS) return;
    cooldowns.set(model, { until: now + OVERLOADED_COOLDOWN_MS, reason: "overloaded" });
}

/**
 * The model kept a request waiting without a word. Finding that out costs every build many seconds,
 * so it is skipped for longer than a model that refused at once, and longer still when it happens again.
 */
export function recordModelStalled(model: string, now = Date.now()): void {
    const existing = cooldowns.get(model);
    // Builds that were already waiting for it tell nothing new.
    if (existing?.reason === "stalled" && existing.until > now) return;
    const earlier = stalls.get(model);
    const count = earlier && now - earlier.at < STALL_MEMORY_MS ? earlier.count + 1 : 1;
    stalls.set(model, { count, at: now });
    const until = now + STALLED_COOLDOWNS_MS[Math.min(count, STALLED_COOLDOWNS_MS.length) - 1];
    if (existing && existing.until > until) return;
    cooldowns.set(model, { until, reason: "stalled" });
}

export function recordModelSuccess(model: string): void {
    cooldowns.delete(model);
    stalls.delete(model);
}

export function getModelCooldown(model: string, now = Date.now()): CooldownEntry | null {
    const entry = cooldowns.get(model);
    if (!entry) return null;
    if (entry.until <= now) {
        cooldowns.delete(model);
        return null;
    }
    return entry;
}

/**
 * Stable reorder: healthy models first (original order kept), cooling models
 * last, soonest-to-recover first. Nothing is dropped, so a request still has a
 * last resort when every model is cooling.
 */
export function orderModelsByAvailability(models: string[], now = Date.now()): string[] {
    const healthy: string[] = [];
    const cooling: Array<{ model: string; until: number }> = [];
    for (const model of models) {
        const cd = getModelCooldown(model, now);
        if (cd) cooling.push({ model, until: cd.until });
        else healthy.push(model);
    }
    cooling.sort((a, b) => a.until - b.until);
    return [...healthy, ...cooling.map((c) => c.model)];
}

/** True when every listed model is in a daily-quota cooldown. */
export function allModelsDailyExhausted(models: string[], now = Date.now()): boolean {
    return (
        models.length > 0 &&
        models.every((m) => getModelCooldown(m, now)?.reason === "daily_quota")
    );
}

/** Earliest moment any listed model becomes usable again (ms epoch), or null. */
export function earliestModelRecovery(models: string[], now = Date.now()): number | null {
    let earliest: number | null = null;
    for (const m of models) {
        const cd = getModelCooldown(m, now);
        if (!cd) return now;
        earliest = earliest === null ? cd.until : Math.min(earliest, cd.until);
    }
    return earliest;
}

/** Test helper. */
export function resetModelCooldowns(): void {
    cooldowns.clear();
    stalls.clear();
}
