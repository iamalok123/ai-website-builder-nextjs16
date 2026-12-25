import { z } from "zod";
import { isEmailAccepted } from "@/lib/auth/mode";
import { getViewer, unauthorized } from "@/lib/auth/viewer";
import { startCheckout } from "@/lib/billing/checkout";
import { BILLING_LIMIT, billingError, isSameOrigin } from "@/lib/billing/http";
import { PRODUCT_KEYS } from "@/lib/plans/catalog";
import { allowRequest } from "@/lib/rate-limit";
import { readSmallJson } from "@/lib/request-body";

export const runtime = "nodejs";

const Body = z.object({ product: z.enum(PRODUCT_KEYS), returnTo: z.string().max(2048).default("/") });

/** Starts a payment and returns the address of Stripe's page. */
export async function POST(req: Request) {
    if (!isSameOrigin(req)) return Response.json({ message: "Request blocked." }, { status: 403 });
    const viewer = await getViewer();
    if (!viewer) return unauthorized();
    if (!isEmailAccepted(viewer.emailVerified)) {
        return Response.json({ message: "Confirm your email address first." }, { status: 403 });
    }
    if (!allowRequest(`billing:${viewer.userId}`, BILLING_LIMIT)) {
        return Response.json({ message: "Too many tries. Please wait a few minutes." }, { status: 429 });
    }
    const body = Body.safeParse(await readSmallJson(req));
    if (!body.success) return Response.json({ message: "Unknown product." }, { status: 400 });
    try {
        return Response.json({ url: await startCheckout({ userId: viewer.userId, ...body.data }) });
    } catch (err) {
        return billingError(err, "checkout");
    }
}
