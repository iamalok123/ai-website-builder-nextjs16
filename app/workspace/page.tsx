import { redirect } from "next/navigation";
import { WorkspaceClient } from "@/components/WorkspaceClient";
import { getWorkspaceUser, getWorkspaceById } from "@/actions/workspace";

interface WorkspacePageProps {
    searchParams: Promise<{ prompt?: string; id?: string; webSearch?: string }>;
}

export default async function WorkspacePage({
    searchParams,
}: WorkspacePageProps) {
    const { prompt, id, webSearch } = await searchParams;

    const returnTo = id
        ? `/workspace?id=${encodeURIComponent(id)}`
        : prompt
          ? `/workspace?prompt=${encodeURIComponent(prompt)}${webSearch === "1" ? "&webSearch=1" : ""}`
          : "/workspace";
    const user = await getWorkspaceUser(returnTo);
    const workspace = id ? await getWorkspaceById(id, user.id) : null;

    if (id && workspace && workspace.userId && workspace.userId !== user.id) {
        redirect("/");
    }

    return (
        <WorkspaceClient
            key={workspace?.id ?? "new"}
            initialPrompt={prompt ?? null}
            workspace={workspace}
            userCredits={user.credits}
            userId={user.id}
            userPlan={user.plan}
        />
    );
}
