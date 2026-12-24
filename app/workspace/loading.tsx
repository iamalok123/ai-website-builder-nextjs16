import { ZephyreProcessLoader } from "@/components/OrbitalRingLoader";
import { Skeleton } from "@/components/ui/skeleton";

/** Same boxes as the workspace, so nothing jumps when it arrives. The orb stays on the preview side. */
export default function WorkspaceLoading() {
    return (
        <div className="flex h-screen max-h-dvh w-full overflow-hidden bg-background">
            <div className="hidden h-full shrink-0 flex-col border-r md:flex md:w-88 lg:w-100 xl:w-108">
                <div className="flex h-12 shrink-0 items-center justify-between border-b px-4">
                    <Skeleton className="h-5 w-32" />
                    <Skeleton className="h-7 w-20" />
                </div>
                <div className="flex flex-1 flex-col gap-6 px-4 py-4">
                    <Skeleton className="ml-auto h-16 w-3/4 rounded-xl" />
                    <div className="flex flex-col gap-2.5">
                        <Skeleton className="h-4 w-2/5" />
                        <Skeleton className="h-4 w-full" />
                        <Skeleton className="h-4 w-5/6" />
                        <Skeleton className="h-4 w-3/5" />
                    </div>
                </div>
                <div className="p-3">
                    <Skeleton className="h-28 rounded-xl" />
                </div>
            </div>
            <div className="flex min-w-0 flex-1 flex-col">
                <div className="flex h-12 shrink-0 items-center justify-between border-b px-2">
                    <Skeleton className="h-8 w-44" />
                    <Skeleton className="h-8 w-28" />
                </div>
                <div className="flex h-8 shrink-0 items-center border-b px-3">
                    <Skeleton className="h-3.5 w-40" />
                </div>
                <div className="flex flex-1 items-center justify-center p-6">
                    <ZephyreProcessLoader kind="loading" step="Opening your project" size={168} />
                </div>
            </div>
        </div>
    );
}
