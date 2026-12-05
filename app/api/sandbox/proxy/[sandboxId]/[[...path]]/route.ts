import { NextRequest } from "next/server";
import {
    forwardSandboxProxyRequest,
    resolvePathProxyTarget,
} from "@/lib/sandbox-proxy";

export const dynamic = "force-dynamic";

interface RouteContext {
    params: Promise<{ sandboxId: string; path?: string[] }>;
}

/**
 * Path-based reverse proxy (`/api/sandbox/proxy/[sandboxId]/...`) for private E2B
 * sandboxes. Preserves subresource resolution (`/src/main.jsx`, `/@vite/client`, `/api/*`)
 * within the authenticated user's owned sandbox.
 */
async function handlePathProxy(req: NextRequest, context: RouteContext) {
    const { sandboxId, path } = await context.params;
    const resolved = resolvePathProxyTarget(req, sandboxId, path);
    if (resolved.errorResponse || !resolved.targetUrl) {
        return resolved.errorResponse!;
    }

    return forwardSandboxProxyRequest({
        req,
        targetUrl: resolved.targetUrl,
        sandboxId,
        proxyBasePath: `/api/sandbox/proxy/${sandboxId}`,
    });
}

export async function GET(req: NextRequest, context: RouteContext) {
    return handlePathProxy(req, context);
}

export async function HEAD(req: NextRequest, context: RouteContext) {
    return handlePathProxy(req, context);
}

export async function POST(req: NextRequest, context: RouteContext) {
    return handlePathProxy(req, context);
}

export async function PUT(req: NextRequest, context: RouteContext) {
    return handlePathProxy(req, context);
}

export async function PATCH(req: NextRequest, context: RouteContext) {
    return handlePathProxy(req, context);
}

export async function DELETE(req: NextRequest, context: RouteContext) {
    return handlePathProxy(req, context);
}

export async function OPTIONS(req: NextRequest, context: RouteContext) {
    return handlePathProxy(req, context);
}
