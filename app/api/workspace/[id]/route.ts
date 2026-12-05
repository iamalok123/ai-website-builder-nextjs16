import { auth } from "@clerk/nextjs/server";
import { NextRequest, NextResponse } from "next/server";
import { db } from "@/lib/prisma";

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
            messages: true,
            fileData: true,
            sandboxId: true,
            activeRequestId: true,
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
            messages: workspace.messages,
            fileData: workspace.fileData,
            sandboxId: workspace.sandboxId,
            activeRequestId: workspace.activeRequestId,
        },
        credits: workspace.user.credits,
        plan: workspace.user.plan,
    });
}
