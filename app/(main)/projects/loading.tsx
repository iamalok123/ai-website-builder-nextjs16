export default function ProjectsLoading() {
    return (
        <div role="status" aria-label="Loading your projects">
            <h2 className="mb-6 font-display text-2xl font-medium tracking-[-0.02em] sm:text-3xl">Your projects</h2>
            <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
                {Array.from({ length: 6 }, (_, i) => (
                    <div
                        key={i}
                        className="flex h-46 animate-pulse flex-col rounded-2xl border border-z-line bg-z-surface p-5"
                    >
                        <div className="h-5 w-3/5 rounded bg-z-sunken" />
                        <div className="mt-5 h-4 w-full rounded bg-z-sunken" />
                        <div className="mt-2 h-4 w-2/3 rounded bg-z-sunken" />
                        <div className="mt-auto h-4 w-2/5 rounded bg-z-sunken" />
                    </div>
                ))}
            </div>
        </div>
    );
}
