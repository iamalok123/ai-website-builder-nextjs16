import { useEffect, useRef } from "react";
import { isFresh, repairWait, type FreshBuild } from "@/lib/auto-repair";
import type { ErrorInfo } from "@/lib/error-fixer";
import type { FileData } from "@/types/workspace";

interface AutoRepairOptions {
    /** The build that may be repaired. Null once that was tried. */
    build: FreshBuild | null | undefined;
    error: ErrorInfo | null;
    project: FileData | null;
    /** Something is being built, started or typed right now. */
    isBusy: boolean;
    onRepair: () => void;
}

/** Repairs a fresh build when its preview stays crashed for a moment. */
export function useAutoRepair({ build, error, project, isBusy, onRepair }: AutoRepairOptions): void {
    const repairRef = useRef(onRepair);
    /** What was on the screen when the build arrived belongs to the version before it. */
    const seenRef = useRef<{ build: FreshBuild; error: ErrorInfo | null } | null>(null);

    useEffect(() => {
        repairRef.current = onRepair;
    }, [onRepair]);

    useEffect(() => {
        if (!build || !project) return;
        if (seenRef.current?.build !== build) seenRef.current = { build, error };
        if (error === seenRef.current.error || isBusy || !isFresh(build)) return;
        const wait = repairWait(error, project);
        if (wait === null) return;
        const timer = setTimeout(() => repairRef.current(), wait);
        return () => clearTimeout(timer);
    }, [build, error, project, isBusy]);
}
