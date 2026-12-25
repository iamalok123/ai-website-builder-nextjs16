import { z } from "zod";
import { safeReturnPath } from "@/lib/auth/return-path";
import { getViewer, unauthorized } from "@/lib/auth/viewer";
import { siteUrl } from "@/lib/billing/checkout";
import { BILLING_LIMIT, billingError, isSameOrigin } from "@/lib/billing/http";
import { createPortalUrl } from "@/lib/billing/portal";
import { allowRequest } from "@/lib/rate-limit";
import { readSmallJson } from "@/lib/request-body";

export const runtime = "nodejs";

const Body = z.object({ returnTo: z.string().max(2048).default("/") });

/** Opens Stripe's page for cards, invoices, plan changes and cancelling. */
export async function POST(req: Request) {
    if (!isSameOrigin(req)) return Response.json({ message: "Request blocked." }, { status: 403 });
    const viewer = await getViewer();
    if (!viewer) return unauthorized();
    if (!allowRequest(`billing:${viewer.userId}`, BILLING_LIMIT)) {
        return Response.json({ message: "Too many tries. Please wait a few minutes." }, { status: 429 });
    }
    const body = Body.safeParse((await readSmallJson(req)) ?? {});
    try {
        const returnUrl = siteUrl() + safeReturnPath(body.data?.returnTo, "/");
        return Response.json({ url: await createPortalUrl({ userId: viewer.userId, returnUrl }) });
    } catch (err) {
        return billingError(err, "portal");
    }
}
