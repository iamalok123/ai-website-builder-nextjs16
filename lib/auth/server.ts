import "server-only";
import { betterAuth } from "better-auth";
import { prismaAdapter } from "@better-auth/prisma-adapter";
import { nextCookies } from "better-auth/next-js";
import { db } from "@/lib/prisma";
import { appUrlFrom } from "@/lib/auth/mode";
import { PASSWORD_MAX, PASSWORD_MIN, secureBeforeLinking, sharedAccount } from "@/lib/auth/shared-account";
import { CREDIT_SCALE } from "@/lib/credits/account";

const env = process.env;
const appUrl = appUrlFrom(env);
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
            // Per address. As slow for someone guessing passwords as the library's 3 per 10 seconds,
            // but people who share a college or mobile network don't lock each other out.
            "/sign-in/*": { window: 60, max: 20 },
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
        minPasswordLength: PASSWORD_MIN,
        maxPasswordLength: PASSWORD_MAX,
        // The site sends no email. A forgotten password is replaced after confirming with Google.
    },
    socialProviders: {
        ...(env.GOOGLE_CLIENT_ID && env.GOOGLE_CLIENT_SECRET
            ? {
                  google: {
                      clientId: env.GOOGLE_CLIENT_ID,
                      clientSecret: env.GOOGLE_CLIENT_SECRET,
                      prompt: "select_account" as const,
                      // Only a sign-in that asks for it may open a new account. Someone who forgot their
                      // password and picks the wrong Google account must not end up in an empty one.
                      disableImplicitSignUp: true,
                  },
              }
            : {}),
    },
    databaseHooks: {
        account: { create: { before: secureBeforeLinking } },
        user: {
            create: {
                // New accounts start at 0. The first monthly refill gives them their Free credits.
                before: async (user) => ({
                    data: { ...user, image: user.image ?? "", credits: 0, creditScale: CREDIT_SCALE, plan: "free" },
                }),
            },
        },
    },
    // nextCookies has to be last.
    plugins: [sharedAccount, nextCookies()],
});
