import "server-only";
import { cache } from "react";
import { headers } from "next/headers";
import { redirect } from "next/navigation";
import { db } from "@/lib/prisma";
import { auth } from "@/lib/auth/server";
import { settleAccountRow } from "@/lib/credits/account";
import type { Plan } from "@/lib/plans/catalog";

/**
 * The one place that answers "who is this?". Routes, pages and actions never talk to
 * the sign-in provider directly and never trust a user ID sent by the browser.
 */
export interface Identity {
    userId: string;
}

export interface Viewer extends Identity {
    name: string;
    email: string;
    emailVerified: boolean;
    imageUrl: string;
    plan: Plan;
    /** Total balance, up to date with refills. */
    credits: number;
    /** The bought part of `credits`. */
    purchasedCredits: number;
    /** Has a Stripe customer, so the billing page has something to show. */
    hasBilling: boolean;
}

/** Cheap identity check, for requests that need neither plan nor balance. */
export const getIdentity = cache(async (): Promise<Identity | null> => {
    const session = await auth.api.getSession({ headers: await headers() });
    return session && { userId: session.user.id };
});

/** The signed-in person with their current plan and credits, or null. */
export const getViewer = cache(async (): Promise<Viewer | null> => {
    const identity = await getIdentity();
    if (!identity) return null;
    const row = await db.user.findUnique({
        where: { id: identity.userId },
        select: {
            id: true,
            name: true,
            email: true,
            emailVerified: true,
            imageUrl: true,
            credits: true,
            purchasedCredits: true,
            creditScale: true,
            plan: true,
            legacyPlanUntil: true,
            lastCreditGrantKey: true,
            stripeCustomerId: true,
        },
    });
    const account = row && (await settleAccountRow(row));
    if (!account) return null;
    return {
        ...identity,
        name: row.name,
        email: row.email,
        emailVerified: row.emailVerified,
        imageUrl: row.imageUrl,
        plan: account.plan,
        credits: account.credits,
        purchasedCredits: account.purchased,
        hasBilling: row.stripeCustomerId !== null,
    };
});

/**
 * For the sign-in pages. Asks the database, because a session that ended elsewhere stays readable from
 * its cookie for a minute, and sending that person back would bounce them between two pages.
 */
export async function hasLiveSession(): Promise<boolean> {
    const session = await auth.api.getSession({ headers: await headers(), query: { disableCookieCache: true } });
    return session !== null && (await getViewer()) !== null;
}

/** For pages. Sends visitors to sign-in and brings them back afterwards. */
export async function requireViewer(returnTo = "/"): Promise<Viewer> {
    const viewer = await getViewer();
    if (!viewer) redirect(`/sign-in?next=${encodeURIComponent(returnTo)}`);
    return viewer;
}

export function unauthorized(): Response {
    return Response.json({ message: "Please sign in to continue.", error: "Unauthorized" }, { status: 401 });
}
