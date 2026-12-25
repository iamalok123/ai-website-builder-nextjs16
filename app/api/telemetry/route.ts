import { getIdentity } from "@/lib/auth/viewer";
import { NextRequest } from "next/server";
import { z } from "zod";
import { sendInngestEvent } from "@/lib/inngest/client";
import { allowRequest } from "@/lib/rate-limit";
import { readBodyText } from "@/lib/request-body";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const TelemetrySchema = z.object({
    marks: z
        .record(z.string().max(40), z.number().finite().min(0).max(30 * 60 * 1000))
        .refine((m) => Object.keys(m).length > 0 && Object.keys(m).length <= 20, {
            message: "between 1 and 20 marks",
        }),
    workspaceId: z.string().max(64).nullish(),
    requestId: z.string().max(80).nullish(),
});

/** Accepts browser timing marks and forwards them to Inngest. Always cheap; never blocks UX. */
export async function POST(req: NextRequest) {
    const identity = await getIdentity();
    if (!identity) {
        return new Response(null, { status: 401 });
    }

    if (!allowRequest(`telemetry:${identity.userId}`, [{ max: 60, windowMs: 60_000 }])) {
        return new Response(null, { status: 429 });
    }

    const raw = await readBodyText(req, 4_096).catch(() => "");
    if (raw === null) {
        return new Response(null, { status: 413 });
    }

    let json: unknown;
    try {
        json = JSON.parse(raw);
    } catch {
        return new Response(null, { status: 400 });
    }
    const parsed = TelemetrySchema.safeParse(json);
    if (!parsed.success) {
        return new Response(null, { status: 400 });
    }

    await sendInngestEvent({
        name: "zephyre/client.timing",
        data: {
            userId: identity.userId,
            workspaceId: parsed.data.workspaceId ?? null,
            requestId: parsed.data.requestId ?? null,
            marks: parsed.data.marks,
        },
    });

    return new Response(null, { status: 204 });
}
