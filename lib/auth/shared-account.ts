import "server-only";
import type { BetterAuthPlugin, GenericEndpointContext } from "better-auth";
import { APIError, createAuthEndpoint, createAuthMiddleware, sensitiveSessionMiddleware } from "better-auth/api";
import { verifyJWT } from "better-auth/crypto";
import { z } from "zod";

/**
 * One email address is one account, whichever way someone signs in.
 *
 * Anyone can type any address at sign-up, so an unconfirmed address proves nothing. Google
 * does prove it. When Google meets an unconfirmed account with the same address, the person
 * gets that account and its projects, and a password set by somebody else stops working.
 */
export const PASSWORD_MIN = 8;
export const PASSWORD_MAX = 128;

/** Accounts whose password was chosen or entered correctly in this browser. Survives signing out. */
const KNOWN = { name: "known_accounts", maxAge: 60 * 60 * 24 * 30 };
const KNOWN_LIMIT = 5;
/** Set after Google sign-in, so someone who forgot their password can choose a new one. */
const PROOF = { name: "google_proof", maxAge: 10 * 60 };

type Cookie = typeof KNOWN;

async function readCookie(ctx: GenericEndpointContext, cookie: Cookie): Promise<string> {
    const { name } = ctx.context.createAuthCookie(cookie.name);
    return (await ctx.getSignedCookie(name, ctx.context.secret)) || "";
}

async function writeCookie(ctx: GenericEndpointContext, cookie: Cookie, value: string): Promise<void> {
    const { name, attributes } = ctx.context.createAuthCookie(cookie.name, { maxAge: cookie.maxAge });
    await ctx.setSignedCookie(name, value, ctx.context.secret, attributes);
}

const knownAccounts = async (ctx: GenericEndpointContext) => (await readCookie(ctx, KNOWN)).split(".").filter(Boolean);

async function rememberAccount(ctx: GenericEndpointContext, userId: string): Promise<void> {
    const others = (await knownAccounts(ctx)).filter((id) => id !== userId);
    await writeCookie(ctx, KNOWN, [userId, ...others].slice(0, KNOWN_LIMIT).join("."));
}

async function hasFreshGoogleProof(ctx: GenericEndpointContext, userId: string): Promise<boolean> {
    // The time is part of the signed value, because a browser may keep a cookie for longer.
    const [owner, expiresAt] = (await readCookie(ctx, PROOF)).split(".");
    return owner === userId && Number(expiresAt) > Date.now();
}

/**
 * Runs just before a Google login is attached. Sign-in only gets this far when Google
 * confirmed the same email address.
 */
export async function secureBeforeLinking(
    account: { userId: string; providerId: string },
    ctx: GenericEndpointContext | null
): Promise<void> {
    if (!ctx || account.providerId === "credential") return;
    const { internalAdapter } = ctx.context;
    const user = await internalAdapter.findUserById(account.userId);
    if (user) await dropForeignPassword(ctx, user);
}

/** Before an address is confirmed: a password that wasn't chosen in this browser may be a stranger's. */
async function dropForeignPassword(ctx: GenericEndpointContext, user: { id: string; emailVerified: boolean }): Promise<void> {
    if (user.emailVerified || (await knownAccounts(ctx)).includes(user.id)) return;
    const { internalAdapter } = ctx.context;
    const accounts = await internalAdapter.findAccounts(user.id);
    for (const { id, providerId } of accounts) {
        if (providerId === "credential") await internalAdapter.deleteAccount(id);
    }
    await internalAdapter.deleteUserSessions(user.id);
}

async function passwordState(ctx: GenericEndpointContext, userId: string) {
    const account = await ctx.context.internalAdapter.findCredentialAccount(userId);
    const hash = account?.password ?? null;
    return { hash, hasPassword: hash !== null, needsCurrent: hash !== null && !(await hasFreshGoogleProof(ctx, userId)) };
}

export const sharedAccount = {
    id: "shared-account",
    hooks: {
        before: [
            {
                // Someone else may have signed up with this address, hoping its owner clicks the link.
                matcher: (ctx) => ctx.path === "/verify-email",
                handler: createAuthMiddleware(async (ctx) => {
                    const token: unknown = ctx.query?.token;
                    if (typeof token !== "string") return;
                    const claims = await verifyJWT<{ email?: string; updateTo?: string }>(token, ctx.context.secret);
                    if (!claims?.email || claims.updateTo) return;
                    const found = await ctx.context.internalAdapter.findUserByEmail(claims.email);
                    if (found) await dropForeignPassword(ctx, found.user);
                }),
            },
        ],
        after: [
            {
                matcher: (ctx) => ctx.path === "/sign-in/email" || ctx.path === "/sign-up/email",
                handler: createAuthMiddleware(async (ctx) => {
                    // While the email is unconfirmed there is no session yet, only the new user in the answer.
                    // For an address that is taken, the library answers with a made-up id, which matches nobody.
                    const answer = ctx.context.returned as { user?: { id?: unknown } } | undefined;
                    const id = ctx.context.newSession?.user.id ?? (ctx.path === "/sign-up/email" ? answer?.user?.id : undefined);
                    if (typeof id === "string" && id) await rememberAccount(ctx, id);
                }),
            },
            {
                matcher: (ctx) => ctx.path === "/callback/:id",
                handler: createAuthMiddleware(async (ctx) => {
                    const user = ctx.context.newSession?.user;
                    if (user) await writeCookie(ctx, PROOF, `${user.id}.${Date.now() + PROOF.maxAge * 1000}`);
                }),
            },
        ],
    },
    endpoints: {
        passwordStatus: createAuthEndpoint("/password/status", { method: "GET", use: [sensitiveSessionMiddleware] }, async (ctx) => {
            const { hasPassword, needsCurrent } = await passwordState(ctx, ctx.context.session.user.id);
            return ctx.json({ hasPassword, needsCurrent });
        }),
        /** Adds a password to an account made with Google, or changes the one it has. */
        savePassword: createAuthEndpoint(
            "/password/save",
            {
                method: "POST",
                body: z.object({
                    newPassword: z.string().min(PASSWORD_MIN).max(PASSWORD_MAX),
                    currentPassword: z.string().max(PASSWORD_MAX).optional(),
                }),
                use: [sensitiveSessionMiddleware],
            },
            async (ctx) => {
                const { user, session } = ctx.context.session;
                const { internalAdapter, password } = ctx.context;
                const { newPassword, currentPassword } = ctx.body;
                const { hash, needsCurrent } = await passwordState(ctx, user.id);
                if (needsCurrent && !(currentPassword && (await password.verify({ hash: hash!, password: currentPassword })))) {
                    throw new APIError("BAD_REQUEST", { code: "INVALID_PASSWORD", message: "Invalid password" });
                }

                const newHash = await password.hash(newPassword);
                if (await internalAdapter.findCredentialAccount(user.id)) await internalAdapter.updatePassword(user.id, newHash);
                else {
                    await internalAdapter.linkAccount({
                        userId: user.id,
                        providerId: "credential",
                        accountId: user.id,
                        password: newHash,
                    });
                }
                const others = (await internalAdapter.listSessions(user.id)).filter((s) => s.token !== session.token);
                if (others.length > 0) await internalAdapter.deleteSessions(others.map((s) => s.token));
                await rememberAccount(ctx, user.id);
                return ctx.json({ status: true });
            }
        ),
    },
    rateLimit: [{ pathMatcher: (path) => path === "/password/save", window: 60, max: 5 }],
} satisfies BetterAuthPlugin;
