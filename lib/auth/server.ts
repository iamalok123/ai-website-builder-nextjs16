import "server-only";
import { betterAuth } from "better-auth";
import { prismaAdapter } from "@better-auth/prisma-adapter";
import { nextCookies } from "better-auth/next-js";
import { db } from "@/lib/prisma";
import { sendEmail } from "@/lib/email";
import { appUrlFrom, isEmailConfigured } from "@/lib/auth/mode";
import { PASSWORD_MAX, PASSWORD_MIN, secureBeforeLinking, sharedAccount } from "@/lib/auth/shared-account";
import { CREDIT_SCALE } from "@/lib/credits/account";

const env = process.env;
const appUrl = appUrlFrom(env);
const sendsEmail = isEmailConfigured(env);
const signInUrl = `${appUrl}/sign-in`;

export const auth = betterAuth({
    appName: "Zephyre",
    baseURL: appUrl,
    secret: env.BETTER_AUTH_SECRET,
    trustedOrigins: appUrl ? [appUrl] : [],
    telemetry: { enabled: false },
    database: prismaAdapter(db, { provider: "postgresql", transaction: true }),

    user: {
        modelName: "user",
        fields: { image: "imageUrl" },
        additionalFields: {
            // `input: false` means the browser can never set these.
            credits: { type: "number", input: false, returned: false, required: false },
            creditScale: { type: "number", input: false, returned: false, required: false },
            plan: { type: "string", input: false, returned: false, required: false },
        },
    },
    session: {
        modelName: "authSession",
        expiresIn: 60 * 60 * 24 * 30,
        updateAge: 60 * 60 * 24,
        // Saves a query on each preview asset. A session ended elsewhere stops within a minute.
        cookieCache: { enabled: true, maxAge: 60 },
    },
    account: {
        modelName: "authAccount",
        encryptOAuthTokens: true,
        // No trusted providers, on purpose: accounts are only joined when both sides verified the email.
        // An unconfirmed account may be joined, because secureBeforeLinking makes that safe first.
        accountLinking: { enabled: true, requireLocalEmailVerified: false },
    },
    verification: { modelName: "authVerification", storeIdentifier: "hashed" },
    rateLimit: {
        enabled: true,
        storage: "database",
        modelName: "authRateLimit",
        // Read on every page. It is signed or a cheap lookup, and must not write to the database.
        customRules: {
            "/get-session": false,
            // Every account starts with free credits, so one address can't open them without end.
            // Rejected tries count too, so there is room for a class or an office behind one address.
            "/sign-up/email": { window: 60 * 60, max: 20 },
        },
    },
    advanced: {
        // Said out loud because the library drops this check when a TEST variable happens to be set.
        disableOriginCheck: false,
        cookiePrefix: "zephyre",
        // Render's network sets this header itself, so a visitor can't pretend to be someone else.
        ipAddress: { ipAddressHeaders: env.RENDER ? ["cf-connecting-ip"] : ["x-forwarded-for"] },
    },
    onAPIError: { errorURL: signInUrl },

    emailAndPassword: {
        enabled: true,
        requireEmailVerification: sendsEmail,
        minPasswordLength: PASSWORD_MIN,
        maxPasswordLength: PASSWORD_MAX,
        revokeSessionsOnPasswordReset: true,
        sendResetPassword: sendsEmail
            ? async ({ user, url }) => {
                  void sendEmail({ kind: "reset-password", to: user.email, url });
              }
            : undefined,
        // Opening the emailed link proves the person owns the address.
        onPasswordReset: async ({ user }) => {
            await db.user.update({ where: { id: user.id }, data: { emailVerified: true }, select: { id: true } });
        },
        onExistingUserSignUp: async ({ user }) => {
            void sendEmail({ kind: "already-registered", to: user.email, url: signInUrl });
        },
    },
    emailVerification: {
        sendOnSignUp: sendsEmail,
        sendOnSignIn: sendsEmail,
        autoSignInAfterVerification: true,
        sendVerificationEmail: sendsEmail
            ? async ({ user, url }) => {
                  void sendEmail({ kind: "verify-email", to: user.email, url });
              }
            : undefined,
    },
    socialProviders: {
        ...(env.GOOGLE_CLIENT_ID && env.GOOGLE_CLIENT_SECRET
            ? {
                  google: {
                      clientId: env.GOOGLE_CLIENT_ID,
                      clientSecret: env.GOOGLE_CLIENT_SECRET,
                      prompt: "select_account" as const,
                  },
              }
            : {}),
    },
    databaseHooks: {
        account: { create: { before: secureBeforeLinking } },
        user: {
            create: {
                // New accounts start at 0. The first monthly refill gives them their Free
                // credits, once the email is accepted.
                before: async (user) => ({
                    data: { ...user, image: user.image ?? "", credits: 0, creditScale: CREDIT_SCALE, plan: "free" },
                }),
            },
        },
    },
    // nextCookies has to be last.
    plugins: [sharedAccount, nextCookies()],
});
