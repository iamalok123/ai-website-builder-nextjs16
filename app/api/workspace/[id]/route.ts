import { auth } from "@clerk/nextjs/server";
import { NextRequest, NextResponse } from "next/server";
import { db } from "@/lib/prisma";
import {
    MAX_WORKSPACE_SNAPSHOTS,
    hydrateWorkspaceMessages,
} from "@/lib/workspace-persistence";

export const dynamic = "force-dynamic";

export async function GET(
    _req: NextRequest,
    context: { params: Promise<{ id: string }> }
) {
    const { userId: clerkId } = await auth();
    if (!clerkId) {
        return NextResponse.json({ message: "Unauthorized" }, { status: 401 });
    }

    const { id } = await context.params;
    if (!id) {
        return NextResponse.json({ message: "Workspace ID required" }, { status: 400 });
    }

    const workspace = await db.workspace.findFirst({
        where: {
            id,
            user: { clerkId },
        },
        select: {
            id: true,
            title: true,
            version: true,
            messages: true,
            fileData: true,
            sandboxId: true,
            activeRequestId: true,
            messageRecords: {
                orderBy: { seq: "asc" },
                select: {
                    role: true,
                    content: true,
                    displayContent: true,
                    imageUrl: true,
                    attachedFiles: true,
                    agentProcess: true,
                },
            },
            snapshots: {
                orderBy: [{ createdAt: "desc" }, { version: "desc" }],
                take: MAX_WORKSPACE_SNAPSHOTS,
                select: {
                    id: true,
                    version: true,
                    source: true,
                    summary: true,
                    title: true,
                    createdAt: true,
                },
            },
            user: {
                select: {
                    credits: true,
                    plan: true,
                },
            },
        },
    });

    if (!workspace) {
        return NextResponse.json({ message: "Workspace not found" }, { status: 404 });
    }

    return NextResponse.json({
        workspace: {
            id: workspace.id,
            title: workspace.title,
            version: workspace.version ?? 1,
            messages: hydrateWorkspaceMessages(workspace.messages, workspace.messageRecords),
            fileData: workspace.fileData,
            snapshots: workspace.snapshots ?? [],
            sandboxId: workspace.sandboxId,
            activeRequestId: workspace.activeRequestId,
        },
        credits: workspace.user.credits,
        plan: workspace.user.plan,
    });
}
