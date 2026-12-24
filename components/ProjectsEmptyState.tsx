export function ProjectsEmptyState() {
    return (
        <div className="rounded-2xl border border-dashed border-z-line px-6 py-16 text-center">
            <h3 className="font-display text-2xl font-medium tracking-[-0.02em]">No projects yet</h3>
            <p className="mx-auto mt-2 max-w-sm text-base leading-relaxed text-z-muted">
                Describe an app in the box above and it will be saved here.
            </p>
        </div>
    );
}
