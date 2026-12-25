import arcjet, {
    createRemoteClient,
    detectBot,
    tokenBucket,
    detectPromptInjection,
    sensitiveInfo,
    validateEmail,
} from "@arcjet/next";

// Note: Route-level Arcjet client for /api/gen-ai-code and /api/improve.
// shield + detectBot handled globally in proxy.ts,
// Characteristics: "userId" means each user gets their own token bucket,
// so corporate offices / VPNs sharing an IP don't share rate limits.

const warnedContexts = new Set<string>();

/**
 * Emits a once-per-context warning in production when ARCJET_KEY is missing,
 * so silent protection bypasses are visible in server logs.
 */
export function warnIfArcjetUnconfigured(context: string): void {
    if (process.env.ARCJET_KEY || process.env.NODE_ENV !== "production") {
        return;
    }
    if (!warnedContexts.has(context)) {
        warnedContexts.add(context);
        console.warn(
            `[Arcjet] ARCJET_KEY is unset in production (${context}); rate limiting and prompt injection protection are bypassed.`
        );
    }
}

const API_KEY_PATTERN =
    /^(?:sk-[a-zA-Z0-9_-]{20,}|(?:sk|pk|rk|rkcs)_(?:live|test)_[a-zA-Z0-9]{16,}|AIza[0-9A-Za-z_-]{30,}|gh[pou]_[a-zA-Z0-9]{30,}|github_pat_[a-zA-Z0-9_]{30,}|e2b_[a-zA-Z0-9]{20,}|xox[baprs]-[a-zA-Z0-9-]{15,}|ajkey_[a-zA-Z0-9]{20,})$/;
const AWS_KEY_PATTERN = /^AKIA[0-9A-Z]{16}$/;

/**
 * Custom entity detector for Arcjet `sensitiveInfo`, since Arcjet's native detector
 * only recognizes EMAIL, PHONE_NUMBER, IP_ADDRESS, and CREDIT_CARD_NUMBER.
 */
export function detectSensitiveCredentials(
    tokens: string[]
): Array<"API_KEY" | "AWS_SECRET_KEY" | undefined> {
    const joined = tokens.join("");
    if (AWS_KEY_PATTERN.test(joined) || tokens.some((t) => AWS_KEY_PATTERN.test(t))) {
        return ["AWS_SECRET_KEY"];
    }
    if (API_KEY_PATTERN.test(joined) || tokens.some((t) => API_KEY_PATTERN.test(t))) {
        return ["API_KEY"];
    }
    return [];
}

export interface ArcjetDenialResponse {
    status: number;
    message: string;
    reasonType: string;
}

/**
 * Maps an Arcjet denial reason into an accurate HTTP status code and user-facing message.
 */
export function classifyArcjetDenial(decision: {
    reason?: {
        type?: string;
        isRateLimit?: () => boolean;
        isPromptInjection?: () => boolean;
        isSensitiveInfo?: () => boolean;
    };
}): ArcjetDenialResponse {
    const reason = decision.reason;
    const type = reason?.type ?? "BLOCKED";

    if (reason?.isRateLimit?.() || type === "RATE_LIMIT") {
        return {
            status: 429,
            message: "Too many requests. Please slow down and try again shortly.",
            reasonType: type,
        };
    }

    if (reason?.isPromptInjection?.() || type === "PROMPT_INJECTION") {
        return {
            status: 400,
            message:
                "Your request looks like a prompt injection attempt and was blocked by security checks.",
            reasonType: type,
        };
    }

    if (reason?.isSensitiveInfo?.() || type === "SENSITIVE_INFO") {
        return {
            status: 400,
            message:
                "Your message appears to contain sensitive information (such as an API key or card number). Please remove secrets before submitting.",
            reasonType: type,
        };
    }

    return {
        status: 403,
        message: "Request blocked by security policy.",
        reasonType: type,
    };
}

// Arcjet's default is half a second, which this small server often misses, and a missed check protects
// nothing. An AI run takes many seconds and a sign-up happens once, so both can wait a little longer.
const client = createRemoteClient({ timeout: 2_000 });

/**
 * Sign-ups give free credits, so throwaway addresses and scripts are turned away. One check per sign-up.
 * No shield here: it refuses an address after about a dozen sign-ups, which would lock out people
 * who share one (an office, a college, a mobile network).
 */
export const signUpGuard = arcjet({
    key: process.env.ARCJET_KEY || "ajkey_placeholder",
    client,
    rules: [
        // Only reports in development, where automated tests sign up too.
        detectBot({ mode: process.env.NODE_ENV === "development" ? "DRY_RUN" : "LIVE", allow: [] }),
        validateEmail({ mode: "LIVE", deny: ["DISPOSABLE", "INVALID", "NO_MX_RECORDS"] }),
    ],
});

export const aj = arcjet({
    key: process.env.ARCJET_KEY || "ajkey_placeholder",
    client,
    characteristics: ["userId"],
    rules: [
        // ── Per-user rate limit ────────────────────────────────────────────────
        // Token bucket: 5 generations per 60 seconds per user.
        // Each call to aj.protect() costs `requested` tokens (we pass 1).
        // Adjust refillRate / capacity for your plans as needed.
        tokenBucket({
            mode: "LIVE",
            refillRate: 5, // refill 5 tokens every...
            interval: 60, // ...60 seconds
            capacity: 5, // max burst = 5
        }),

        // ── Prompt injection detection ─────────────────────────────────────────
        // Blocks jailbreak attempts before they hit Gemini.
        // Arcjet inspects the request body automatically — no extra params needed.
        detectPromptInjection({
            mode: "LIVE",
        }),

        // ── Sensitive information ──────────────────────────────────────────────
        // Prevents users from accidentally leaking secrets into Gemini prompts
        // e.g. pasting a .env file with DB credentials or API keys.
        sensitiveInfo({
            mode: "LIVE",
            deny: ["CREDIT_CARD_NUMBER", "API_KEY", "AWS_SECRET_KEY"],
            detect: detectSensitiveCredentials,
            contextWindowSize: 5,
        }),
    ],
});
