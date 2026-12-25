import "server-only";
import { auth, currentUser } from "@clerk/nextjs/server";
import { db } from "@/lib/prisma";
import { CREDIT_SCALE } from "@/lib/credits/account";
import { identityByClerkId, rememberIdentity, type Identity } from "@/lib/auth/legacy-ids";

/** Who is signed in, according to Clerk. Removed once everyone has moved to Better Auth. */
export async function getIdentity(): Promise<Identity | null> {
    const { userId: clerkId } = await auth();
    if (!clerkId) return null;
    return (await identityByClerkId(clerkId)) ?? createFromClerk(clerkId);
}

async function createFromClerk(clerkId: string): Promise<Identity | null> {
    const profile = await currentUser();
    if (!profile) return null;
    const address = profile.primaryEmailAddress ?? profile.emailAddresses[0];
    const name = `${profile.firstName ?? ""} ${profile.lastName ?? ""}`.trim() || profile.username || "User";
    try {
        const user = await db.user.create({
            data: {
                clerkId,
                name,
                email: address?.emailAddress.toLowerCase() ?? `${clerkId}@clerk.local`,
                emailVerified: address?.verification?.status === "verified",
                imageUrl: profile.imageUrl ?? "",
                // The first monthly refill gives new accounts their Free credits.
                credits: 0,
                creditScale: CREDIT_SCALE,
            },
            select: { id: true },
        });
        return rememberIdentity({ userId: user.id, legacyClerkId: clerkId });
    } catch (err) {
        // Two first requests can race. The other one created the account.
        const existing = await identityByClerkId(clerkId);
        if (!existing) console.error("[auth] Could not create the account:", err);
        return existing;
    }
}
