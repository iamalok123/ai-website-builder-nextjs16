import { requireViewer } from "@/lib/auth/viewer";
import { ProjectCard } from "@/components/ProjectCard";
import { getUserProjects } from "@/actions/projects";

export default async function ProjectsPage() {
    const viewer = await requireViewer("/projects");

    return <ProjectCard projects={await getUserProjects()} plan={viewer.plan} />;
}
