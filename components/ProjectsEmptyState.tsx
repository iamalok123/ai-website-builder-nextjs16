import { FolderIcon } from "lucide-react";
import { Empty, EmptyDescription, EmptyHeader, EmptyMedia, EmptyTitle } from "@/components/ui/empty";

export function ProjectsEmptyState() {
    return (
        <Empty className="rounded-2xl border py-16">
            <EmptyHeader>
                <EmptyMedia variant="icon">
                    <FolderIcon />
                </EmptyMedia>
                <EmptyTitle className="font-display text-2xl tracking-[-0.02em]">No projects yet</EmptyTitle>
                <EmptyDescription className="text-base">
                    Describe an app in the box above and it will be saved here.
                </EmptyDescription>
            </EmptyHeader>
        </Empty>
    );
}
