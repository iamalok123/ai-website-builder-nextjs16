import "server-only";
import { signUpGuard, warnIfArcjetUnconfigured } from "@/lib/arcjet";

/** Well-known throwaway inboxes that Arcjet's own list let through when tested in December 2026. */
const THROWAWAY_DOMAINS = new Set([
    "mailinator.com",
    "guerrillamail.com",
    "guerrillamail.net",
    "guerrillamail.org",
    "grr.la",
    "sharklasers.com",
    "temp-mail.org",
    "trashmail.com",
]);

const refuse = (code: string, message: string) => Response.json({ code, message }, { status: 403 });

/**
 * Returns a refusal for throwaway addresses and scripts, or null to continue. When Arcjet can't answer
 * the sign-up continues, and the per-address limit in the auth settings still applies.
 */
export async function checkSignUp(req: Request, body: string): Promise<Response | null> {
    let email: unknown;
    try {
        email = (JSON.parse(body) as { email?: unknown } | null)?.email;
    } catch {
        return null;
    }
    // The auth library reports a missing address in its own words.
    if (typeof email !== "string" || !email) return null;
    const domain = email.trim().toLowerCase().split("@").pop() ?? "";
    if (THROWAWAY_DOMAINS.has(domain)) return refuse("EMAIL_NOT_ACCEPTED", "This email address can't be used.");

    warnIfArcjetUnconfigured("sign-up");
    if (!process.env.ARCJET_KEY) return null;

    try {
        const decision = await signUpGuard.protect(new Request(req.url, { method: "POST", headers: req.headers }), {
            email,
        });
        if (!decision.isDenied()) return null;
        return decision.reason.isEmail()
            ? refuse("EMAIL_NOT_ACCEPTED", "This email address can't be used.")
            : refuse("SIGN_UP_BLOCKED", "This sign-up was blocked.");
    } catch (err) {
        console.warn("[sign-up] Arcjet check failed:", err instanceof Error ? err.message : err);
        return null;
    }
}
