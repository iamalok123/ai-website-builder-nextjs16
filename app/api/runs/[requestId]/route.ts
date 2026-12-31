import { NextRequest } from "next/server";
import { RequestIdSchema } from "@/lib/ai-request-schema";
import { getIdentity, unauthorized } from "@/lib/auth/viewer";
import { db } from "@/lib/prisma";
import { allowRequest } from "@/lib/rate-limit";
import { runHub } from "@/lib/run-hub";
import { findRunOutcome } from "@/lib/run-outcome";
import { pendingRunMarker } from "@/lib/run-state";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const LIMIT = [{ max: 120, windowMs: 60_000 }];

type Context = { params: Promise<{ requestId: string }> };

/** The signed-in person and the run they ask about, or the answer that refuses them. */
async function open(context: Context): Promise<{ userId: string; requestId: string } | Response> {
    const identity = await getIdentity();
    if (!identity) return unauthorized();
    if (!allowRequest(`runs:${identity.userId}`, LIMIT)) {
        return Response.json({ message: "Too many requests. Please wait a moment." }, { status: 429 });
    }
    const requestId = RequestIdSchema.safeParse((await context.params).requestId);
    if (!requestId.success) return Response.json({ status: "unknown", workspaceId: null }, { status: 404 });
    return { userId: identity.userId, requestId: requestId.data };
}

/** Joins a running build, from event number `after` on. A build this server doesn't have gets its outcome as JSON. */
export async function GET(req: NextRequest, context: Context) {
    const asked = await open(context);
    if (asked instanceof Response) return asked;
    const { userId, requestId } = asked;

    const run = runHub.find(userId, requestId);
    if (run) return run.watch(Math.max(0, Number(req.nextUrl.searchParams.get("after")) || 0));

    const outcome = await findRunOutcome(userId, requestId);
    return Response.json(outcome, {
        status: outcome.status === "unknown" ? 404 : 200,
        headers: { "Cache-Control": "no-store" },
    });
}

/** The Stop button. Answers when the credits are settled, so the balance is right straight away. */
export async function DELETE(_req: NextRequest, context: Context) {
    const asked = await open(context);
    if (asked instanceof Response) return asked;
    const { userId, requestId } = asked;

    const stopped = await runHub.stop(userId, requestId);
    if (!stopped) {
        // During a release another server can hold the run. Its next heartbeat sees that the marker is gone.
        await db.workspace.updateMany({
            where: { userId, activeRequestId: pendingRunMarker(requestId) },
            data: { activeRequestId: null },
        });
    }
    return Response.json({ stopped });
}
