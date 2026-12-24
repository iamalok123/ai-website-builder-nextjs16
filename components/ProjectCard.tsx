"use client";

import { useState, useMemo, useEffect } from "react";
import Link from "next/link";
import { formatDistanceToNow } from "date-fns";
import { Trash2, ArrowUpRight, Loader2 } from "lucide-react";
import { ProjectSummary } from "@/actions/projects";
import { DeleteProjectModal } from "@/components/DeleteProjectModal";
import { ProjectsEmptyState } from "@/components/ProjectsEmptyState";

interface ProjectCardProps {
    projects: ProjectSummary[];
}

export function ProjectCard({ projects }: ProjectCardProps) {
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
                        <li
                            key={project.id}
                            aria-busy={isNavigating}
                            className="group relative flex min-h-46 flex-col rounded-2xl border border-z-line bg-z-surface p-5 transition-colors duration-200 focus-within:border-z-ink/50 hover:border-z-ink/50 aria-busy:border-z-accent"
                        >
                            <div className="flex items-start justify-between gap-3">
                                <h3 className="min-w-0 font-display text-xl leading-snug font-medium tracking-[-0.01em]">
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
                                <DeleteProjectModal
                                    project={project}
                                    onDeleted={handleDeleted}
                                    title={`Delete ${project.title ?? "project"}`}
                                    className="relative z-10 -mt-1.5 -mr-1.5 size-9 shrink-0"
                                >
                                    <Trash2 className="size-4" />
                                </DeleteProjectModal>
                            </div>

                            {project.firstPrompt && (
                                <p className="mt-2 line-clamp-2 text-[15px] leading-relaxed text-z-muted">
                                    {project.firstPrompt}
                                </p>
                            )}

                            <p className="mt-auto flex items-center gap-2 pt-5 text-sm text-z-muted">
                                <span suppressHydrationWarning>
                                    {project.updatedAt &&
                                        formatDistanceToNow(new Date(project.updatedAt), { addSuffix: true })}
                                </span>
                                <span aria-hidden="true">·</span>
                                <span>
                                    {messages} message{messages !== 1 ? "s" : ""}
                                </span>
                                {isNavigating ? (
                                    <Loader2 className="ml-auto size-4 animate-spin text-z-accent-text" />
                                ) : (
                                    <ArrowUpRight className="ml-auto size-4 transition-transform duration-300 ease-out-expo group-hover:translate-x-0.5 group-hover:-translate-y-0.5 group-hover:text-z-ink" />
                                )}
                            </p>
                        </li>
                    );
                })}
            </ul>
        </>
    );
}
