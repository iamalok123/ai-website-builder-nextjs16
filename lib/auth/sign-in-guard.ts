import "server-only";
import { allowRequest } from "@/lib/rate-limit";

/**
 * The auth library limits tries per address. This one counts per account, for someone who guesses from many
 * addresses. It is far above what a person needs, and never touches Google or people who are signed in,
 * so nobody can lock someone else out of their account with it.
 */
const TRIES_PER_ACCOUNT = [{ max: 100, windowMs: 60 * 60 * 1000 }];

export function checkSignIn(body: string): Response | null {
    let email: unknown;
    try {
        email = (JSON.parse(body) as { email?: unknown } | null)?.email;
    } catch {
        return null;
    }
    if (typeof email !== "string" || !email) return null;
    // Counted for unknown addresses too, so the answer doesn't reveal which ones have an account.
    if (allowRequest(`sign-in:${email.trim().toLowerCase().slice(0, 320)}`, TRIES_PER_ACCOUNT)) return null;
    return Response.json({ code: "ACCOUNT_TRIES_USED", message: "Too many tries for this account." }, { status: 429 });
}
