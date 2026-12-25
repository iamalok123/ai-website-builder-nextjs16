import "server-only";
import { db } from "@/lib/prisma";

export interface Identity {
    /** User.id in our database. The only ID the app uses. */
    userId: string;
    /** Set for accounts that came from Clerk. Previews started before the move are tagged with it. */
    legacyClerkId: string | null;
}

/** Both IDs of a user never change, so remembering them saves a query on every preview asset. */
const MAX_ENTRIES = 5_000;
const byClerkId = new Map<string, Identity>();
const byUserId = new Map<string, Identity>();

export function rememberIdentity(identity: Identity): Identity {
    if (byUserId.size >= MAX_ENTRIES) {
        byUserId.clear();
        byClerkId.clear();
    }
    byUserId.set(identity.userId, identity);
    if (identity.legacyClerkId) byClerkId.set(identity.legacyClerkId, identity);
    return identity;
}

export async function identityByClerkId(clerkId: string): Promise<Identity | null> {
    const known = byClerkId.get(clerkId);
    if (known) return known;
    const row = await db.user.findUnique({ where: { clerkId }, select: { id: true } });
    return row ? rememberIdentity({ userId: row.id, legacyClerkId: clerkId }) : null;
}

export async function identityByUserId(userId: string): Promise<Identity | null> {
    const known = byUserId.get(userId);
    if (known) return known;
    const row = await db.user.findUnique({ where: { id: userId }, select: { clerkId: true } });
    return row ? rememberIdentity({ userId, legacyClerkId: row.clerkId }) : null;
}
