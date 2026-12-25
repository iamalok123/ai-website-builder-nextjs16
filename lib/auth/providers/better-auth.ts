import "server-only";
import { headers } from "next/headers";
import { auth } from "@/lib/auth/server";
import { identityByUserId, type Identity } from "@/lib/auth/legacy-ids";

/** Who is signed in, according to Better Auth. */
export async function getIdentity(): Promise<Identity | null> {
    const session = await auth.api.getSession({ headers: await headers() });
    return session ? identityByUserId(session.user.id) : null;
}
