"use client";

import { useState, useMemo, useEffect } from "react";
import Link from "next/link";
import { formatDistanceToNow } from "date-fns";
import { useRouter } from "next/navigation";
import { ArrowUpRight, Copy, Trash2 } from "lucide-react";
import { toast } from "sonner";
import { explainFailure } from "@/lib/auth/session-ended";
import { duplicateProject, type ProjectSummary } from "@/actions/projects";
import { TooltipButton } from "@/components/TooltipButton";
import { PLANS, type Plan } from "@/lib/plans/catalog";
import { FEATURES, hasFeature } from "@/lib/plans/entitlements";
import { openPricing } from "@/lib/pricing-dialog";
import { Card, CardAction, CardDescription, CardFooter, CardHeader, CardTitle } from "@/components/ui/card";
import { Spinner } from "@/components/ui/spinner";
import { DeleteProjectModal } from "@/components/DeleteProjectModal";
import { ProjectsEmptyState } from "@/components/ProjectsEmptyState";

interface ProjectCardProps {
    projects: ProjectSummary[];
    plan: Plan;
}

export function ProjectCard({ projects, plan }: ProjectCardProps) {
    const router = useRouter();
    const [copyingId, setCopyingId] = useState<string | null>(null);
    const canDuplicate = hasFeature(plan, "duplicate_project");

    const [deletedIds, setDeletedIds] = useState<Set<string>>(new Set());
    const [navigatingId, setNavigatingId] = useState<string | null>(null);

    useEffect(() => {
        const handlePageShow = () => setNavigatingId(null);
        window.addEventListener("pageshow", handlePageShow);
        return () => window.removeEventListener("pageshow", handlePageShow);
    }, []);

    const projectList = useMemo(
        () => projects.filter((p) => !deletedIds.has(p.id)),
        [projects, deletedIds]
    );

    const handleDeleted = (id: string) => {
        setDeletedIds((prev) => new Set(prev).add(id));
    };

    const handleDuplicate = async (id: string) => {
        if (!canDuplicate) {
            openPricing("duplicate_project");
            return;
        }
        setCopyingId(id);
        const result = await duplicateProject(id).catch(() => null);
        setCopyingId(null);
        if (!result?.success) {
            explainFailure(result, "Couldn't copy the project. Please try again.");
            return;
        }
        toast.success("Project copied");
        router.refresh();
    };

    if (projectList.length === 0) {
        return <ProjectsEmptyState />;
    }

    return (
        <>
            <h2 className="mb-6 flex items-baseline gap-3 font-display text-2xl font-medium tracking-[-0.02em] sm:text-3xl">
                Your projects
                <span className="text-lg text-z-muted tabular-nums">{projectList.length}</span>
            </h2>
            <ul className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
                {projectList.map((project) => {
                    const messages = Math.floor(project.messageCount / 2);
                    const isNavigating = navigatingId === project.id;

                    return (
                        <li key={project.id} aria-busy={isNavigating} className="min-w-0">
                            <Card
                                size="sm"
                                data-busy={isNavigating || undefined}
                                className="group relative h-full min-h-46 [--card-spacing:--spacing(5)] rounded-2xl shadow-none transition-shadow duration-200 focus-within:ring-foreground/50 hover:ring-foreground/50 data-busy:ring-z-accent"
                            >
                                <CardHeader className="gap-2">
                                    <CardTitle className="min-w-0 font-display text-xl! leading-snug tracking-[-0.01em]">
                                        <h3>
                                            {/* The link covers the whole card. Default prefetch loads only the workspace
                                                shell; a full prefetch would read every listed project from the database. */}
                                            <Link
                                                href={`/workspace?id=${project.id}`}
                                                onClick={(event) => {
                                                    if (event.metaKey || event.ctrlKey || event.shiftKey) return;
                                                    setNavigatingId(project.id);
                                                }}
                                                className="line-clamp-1 after:absolute after:inset-0 after:rounded-2xl"
                                            >
                                                {project.title ?? "Untitled project"}
                                            </Link>
                                        </h3>
                                    </CardTitle>
                                    <CardAction className="relative z-10 row-span-1 -mt-1.5 -mr-1.5 flex">
                                        <TooltipButton
                                            label={`Duplicate ${project.title ?? "project"}`}
                                            hint={
                                                canDuplicate
                                                    ? "Duplicate"
                                                    : `Duplicate, part of ${PLANS[FEATURES.duplicate_project.requires].label}`
                                            }
                                            size="icon"
                                            className="text-muted-foreground"
                                            disabled={copyingId !== null}
                                            onClick={() => void handleDuplicate(project.id)}
                                        >
                                            {copyingId === project.id ? <Spinner /> : <Copy />}
                                        </TooltipButton>
                                        <DeleteProjectModal
                                            project={project}
                                            onDeleted={handleDeleted}
                                            title={`Delete ${project.title ?? "project"}`}
                                        >
                                            <Trash2 />
                                        </DeleteProjectModal>
                                    </CardAction>
                                    {project.firstPrompt ? (
                                        <CardDescription className="col-span-full line-clamp-2 text-[15px] leading-relaxed">
                                            {project.firstPrompt}
                                        </CardDescription>
                                    ) : null}
                                </CardHeader>
                                <CardFooter className="mt-auto gap-2 text-sm text-muted-foreground">
                                    <span suppressHydrationWarning>
                                        {project.updatedAt &&
                                            formatDistanceToNow(new Date(project.updatedAt), { addSuffix: true })}
                                    </span>
                                    <span aria-hidden="true">·</span>
                                    <span>
                                        {messages} message{messages !== 1 ? "s" : ""}
                                    </span>
                                    {isNavigating ? (
                                        <Spinner className="ml-auto" />
                                    ) : (
                                        <ArrowUpRight className="ml-auto size-4 transition-transform duration-300 ease-out-expo group-hover:translate-x-0.5 group-hover:-translate-y-0.5 group-hover:text-foreground" />
                                    )}
                                </CardFooter>
                            </Card>
                        </li>
                    );
                })}
            </ul>
        </>
    );
}
