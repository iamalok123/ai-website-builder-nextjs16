import { auth } from "@clerk/nextjs/server";
import { redirect } from "next/navigation";
import { ProjectCard } from "@/components/ProjectCard";
import { getUserProjects } from "@/actions/projects";

export default async function ProjectsPage() {
    const { userId } = await auth();
    if (!userId) redirect("/");

    return <ProjectCard projects={await getUserProjects()} />;
}
