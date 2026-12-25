"use client";

import { useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { toast } from "sonner";
import { explainFailure } from "@/lib/auth/session-ended";
import {
    AlertDialog,
    AlertDialogAction,
    AlertDialogCancel,
    AlertDialogContent,
    AlertDialogDescription,
    AlertDialogFooter,
    AlertDialogHeader,
    AlertDialogTitle,
    AlertDialogTrigger,
} from "@/components/ui/alert-dialog";
import { Button } from "@/components/ui/button";
import { Spinner } from "@/components/ui/spinner";
import { cn } from "@/lib/utils";
import { deleteProject, ProjectSummary } from "@/actions/projects";

interface DeleteProjectModalProps {
    project: ProjectSummary;
    children: React.ReactNode;
    className?: string;
    title?: string;
    onDeleted?: (id: string) => void;
}

export function DeleteProjectModal({
    project,
    children,
    className,
    title,
    onDeleted,
}: DeleteProjectModalProps) {
    const router = useRouter();
    const [open, setOpen] = useState(false);
    const [isPending, startTransition] = useTransition();

    const handleDelete = () => {
        startTransition(async () => {
            try {
                const res = await deleteProject(project.id);
                if (res?.success === false) {
                    explainFailure(res, "Failed to delete project.");
                    return;
                }
                toast.success(`"${project.title ?? "Project"}" deleted`);
                setOpen(false);
                onDeleted?.(project.id);
                router.refresh();
            } catch (err) {
                console.error("[DeleteProjectModal Error]:", err);
                toast.error("Failed to delete project. Please try again.");
            }
        });
    };

    return (
        <AlertDialog open={open} onOpenChange={setOpen}>
            <AlertDialogTrigger
                render={
                    <Button
                        variant="ghost"
                        size="icon"
                        title={title}
                        aria-label={title}
                        className={cn("text-muted-foreground hover:bg-destructive/10 hover:text-destructive", className)}
                    />
                }
            >
                {children}
            </AlertDialogTrigger>
            <AlertDialogContent>
                <AlertDialogHeader>
                    <AlertDialogTitle>Delete this project?</AlertDialogTitle>
                    <AlertDialogDescription className="wrap-anywhere">
                        &ldquo;{project.title ?? "Untitled project"}&rdquo; and its saved versions will be deleted. This
                        cannot be undone.
                    </AlertDialogDescription>
                </AlertDialogHeader>
                <AlertDialogFooter>
                    <AlertDialogCancel disabled={isPending}>Cancel</AlertDialogCancel>
                    <AlertDialogAction variant="destructive" onClick={handleDelete} disabled={isPending}>
                        {isPending ? <Spinner data-icon="inline-start" /> : null}
                        Delete project
                    </AlertDialogAction>
                </AlertDialogFooter>
            </AlertDialogContent>
        </AlertDialog>
    );
}
