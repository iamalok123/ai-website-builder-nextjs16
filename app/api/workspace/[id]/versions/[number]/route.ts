import { z } from "zod";
import { getViewer, unauthorized } from "@/lib/auth/viewer";
import { PLAN_LIMITS } from "@/lib/plans/entitlements";
import { readVersion } from "@/lib/project-versions";
import { allowRequest } from "@/lib/rate-limit";

export const dynamic = "force-dynamic";

const LIMIT = [{ max: 60, windowMs: 60_000 }];
const ParamsSchema = z.object({
    id: z.string().min(1).max(128),
    number: z.string().regex(/^[1-9]\d{0,5}$/).transform(Number),
});

/** The code of one saved version, to look at. Nothing in the project changes. */
export async function GET(_req: Request, context: { params: Promise<{ id: string; number: string }> }) {
    const viewer = await getViewer();
    if (!viewer) return unauthorized();
    if (!allowRequest(`versions:${viewer.userId}`, LIMIT)) {
        return Response.json({ message: "Too many requests. Please wait a moment." }, { status: 429 });
    }
    const asked = ParamsSchema.safeParse(await context.params);
    const stored = asked.success
        ? await readVersion({
              workspaceId: asked.data.id,
              userId: viewer.userId,
              number: asked.data.number,
              keep: PLAN_LIMITS[viewer.plan].versions,
          })
        : null;
    if (!stored) return Response.json({ message: "This version is no longer saved." }, { status: 404 });
    // Unpacked piece by piece, so a large project costs this small server little memory. Next.js compresses the
    // answer itself; one that is compressed already would be compressed twice, and no browser can read that.
    return new Response(new Blob([stored]).stream().pipeThrough(new DecompressionStream("gzip")), {
        headers: {
            "Content-Type": "application/json; charset=utf-8",
            "Cache-Control": "private, no-store",
            "X-Content-Type-Options": "nosniff",
        },
    });
}
