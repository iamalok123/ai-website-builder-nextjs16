import { isBetterAuth } from "@/lib/auth/mode";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

async function handle(request: Request): Promise<Response> {
    // Loaded on demand, so a build that still uses Clerk never needs these settings.
    if (!isBetterAuth) return new Response(null, { status: 404 });
    const { auth } = await import("@/lib/auth/server");
    return auth.handler(request);
}

export { handle as GET, handle as POST };
