import { serve } from "inngest/next";
import type { NextRequest } from "next/server";
import { inngest, isInngestDevMode } from "@/lib/inngest/client";
import { inngestFunctions } from "@/lib/inngest/functions";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";
export const maxDuration = 300;

const handlers = serve({
    client: inngest,
    functions: inngestFunctions,
});

type Handler = (req: NextRequest, ctx: unknown) => Promise<Response>;

/**
 * Without a signing key (production) or INNGEST_DEV=1 (local), the SDK can only
 * fail every request. Answer with a clear 503 instead of a 500 in the logs.
 */
function guarded(handler: Handler): Handler {
    return async (req, ctx) => {
        if (!process.env.INNGEST_SIGNING_KEY && !isInngestDevMode()) {
            return Response.json(
                {
                    error: "Inngest is not configured. Set INNGEST_SIGNING_KEY (production) or INNGEST_DEV=1 (local development).",
                },
                { status: 503 }
            );
        }
        // Inngest always signs its requests. Answer unsigned ones (someone opening the
        // URL in a browser, scanners) with the same 401 the SDK would send, minus its stack trace log.
        if (
            process.env.INNGEST_SIGNING_KEY &&
            !isInngestDevMode() &&
            req.method === "GET" &&
            !req.headers.get("x-inngest-signature")
        ) {
            return Response.json({ message: "Unauthorized" }, { status: 401 });
        }
        return handler(req, ctx);
    };
}

export const GET = guarded(handlers.GET as Handler);
export const POST = guarded(handlers.POST as Handler);
export const PUT = guarded(handlers.PUT as Handler);
