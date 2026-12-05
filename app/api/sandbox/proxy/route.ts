import { NextRequest, NextResponse } from "next/server";
import { forwardSandboxProxyRequest } from "@/lib/sandbox-proxy";

export const dynamic = "force-dynamic";

/**
 * Legacy query-parameter reverse-proxy for E2B sandboxes (`?url=...`).
 * Enforces user ownership via sandbox metadata before forwarding any traffic.
 */
async function handleQueryProxy(req: NextRequest) {
    const { searchParams } = new URL(req.url);
    const targetUrl = searchParams.get("url");

    if (!targetUrl) {
        return NextResponse.json(
            { error: "Missing required 'url' query parameter" },
            { status: 400 }
        );
    }

    let parsedUrl: URL;
    try {
        parsedUrl = new URL(targetUrl);
    } catch {
        return NextResponse.json({ error: "Invalid target URL format" }, { status: 400 });
    }

    return forwardSandboxProxyRequest({
        req,
        targetUrl: parsedUrl,
        sandboxId: null,
    });
}

export async function GET(req: NextRequest) {
    return handleQueryProxy(req);
}

export async function HEAD(req: NextRequest) {
    return handleQueryProxy(req);
}

export async function POST(req: NextRequest) {
    return handleQueryProxy(req);
}

export async function PUT(req: NextRequest) {
    return handleQueryProxy(req);
}

export async function PATCH(req: NextRequest) {
    return handleQueryProxy(req);
}

export async function DELETE(req: NextRequest) {
    return handleQueryProxy(req);
}

export async function OPTIONS(req: NextRequest) {
    return handleQueryProxy(req);
}
