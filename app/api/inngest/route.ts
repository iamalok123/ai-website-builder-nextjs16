import { serve } from "inngest/next";
import { NextRequest } from "next/server";
import { inngest, isInngestDevMode } from "@/lib/inngest/client";
import { inngestFunctions } from "@/lib/inngest/functions";
import { readBodyBytes } from "@/lib/request-body";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";
export const maxDuration = 300;

/** Far more than our small events need. The SDK itself would read any size before checking the signature. */
const MAX_BODY_BYTES = 1024 * 1024;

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
        // Inngest always signs its requests. Answer unsigned ones (someone opening the URL in a browser,
        // scanners) with the same 401 the SDK would send, minus its stack trace log. PUT asks for a sync,
        // which the SDK answers without a signature.
        if (!isInngestDevMode() && req.method !== "PUT" && !req.headers.get("x-inngest-signature")) {
            return Response.json({ message: "Unauthorized" }, { status: 401 });
        }
        if (!req.body) return handler(req, ctx);
        const body = await readBodyBytes(req, MAX_BODY_BYTES);
        if (!body) return Response.json({ message: "Too large" }, { status: 413 });
        const checked = new NextRequest(req.url, { method: req.method, headers: req.headers, body: new Uint8Array(body) });
        return handler(checked, ctx);
    };
}

export const GET = guarded(handlers.GET as Handler);
export const POST = guarded(handlers.POST as Handler);
export const PUT = guarded(handlers.PUT as Handler);
