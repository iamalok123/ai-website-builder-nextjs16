"use client";

import { useCallback, useState, type ComponentProps } from "react";
import { WorkspaceClient } from "@/components/WorkspaceClient";

type WorkspaceScreenProps = Omit<ComponentProps<typeof WorkspaceClient>, "onProjectCreated">;

/**
 * Starts afresh for another project, but not when a new one gets its id. The page only learns that id with the next
 * answer from the server, and starting afresh then would throw away what the person is typing.
 */
export function WorkspaceScreen(props: WorkspaceScreenProps) {
    const id = props.workspace?.id ?? null;
    const [shown, setShown] = useState({ id, createdId: null as string | null, screen: 0 });
    if (id !== shown.id) {
        const isSameProject = id !== null && id === shown.createdId;
        setShown({ id, createdId: null, screen: isSameProject ? shown.screen : shown.screen + 1 });
    }
    const handleCreated = useCallback((createdId: string) => setShown((current) => ({ ...current, createdId })), []);

    return <WorkspaceClient key={shown.screen} {...props} onProjectCreated={handleCreated} />;
}
