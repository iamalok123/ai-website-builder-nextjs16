export interface RateRule {
    max: number;
    windowMs: number;
}

const MAX_TRACKED_KEYS = 5_000;
const hits = new Map<string, number[]>();

/**
 * Counts one request and says whether it is within every rule. It lives in this server's memory, so it
 * costs nothing and keeps working when an outside service is slow, down or out of its monthly quota.
 */
export function allowRequest(key: string, rules: RateRule[], now = Date.now()): boolean {
    const longest = Math.max(...rules.map((rule) => rule.windowMs));
    const recent = (hits.get(key) ?? []).filter((time) => time > now - longest);
    const allowed = rules.every(
        (rule) => recent.filter((time) => time > now - rule.windowMs).length < rule.max
    );
    if (allowed) recent.push(now);

    // Moving the key to the end keeps the least recently active one first, ready to drop.
    hits.delete(key);
    hits.set(key, recent);
    if (hits.size > MAX_TRACKED_KEYS) hits.delete(hits.keys().next().value!);
    return allowed;
}

export function resetRateLimits(): void {
    hits.clear();
}
