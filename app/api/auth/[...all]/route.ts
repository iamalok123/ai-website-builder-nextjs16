import { auth } from "@/lib/auth/server";
import { checkSignUp } from "@/lib/auth/sign-up-guard";
import { readBodyText, SMALL_BODY_BYTES } from "@/lib/request-body";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export const GET = (request: Request): Promise<Response> => auth.handler(request);

export async function POST(request: Request): Promise<Response> {
    // Anyone can reach these addresses without an account, so the size is checked before anything else.
    const body = await readBodyText(request, SMALL_BODY_BYTES);
    if (body === null) return Response.json({ message: "Request is too large" }, { status: 413 });

    if (new URL(request.url).pathname.replace(/\/+$/, "").endsWith("/sign-up/email")) {
        // The auth library also reads HTML forms. Our own page only sends JSON, which is what gets checked.
        if (!/^application\/json\b/i.test(request.headers.get("content-type") ?? "")) {
            return Response.json({ message: "Send JSON" }, { status: 415 });
        }
        const refused = await checkSignUp(request, body);
        if (refused) return refused;
    }
    return auth.handler(
        new Request(request.url, { method: "POST", headers: request.headers, body: body || undefined })
    );
}
