import type { ErrorInfo } from "@/lib/error-fixer";
import type { FileData } from "@/types/workspace";

/**
 * When a build that has just finished crashes in the preview, it is repaired once without being asked.
 * The browser decides when; the server allows it once per build (lib/credits/reservations.ts).
 */

/** Begins the chat message of a repair, which is also how a repair is told from a fix someone asked for. */
export const AUTO_REPAIR_LABEL = "🔧 Automatic free repair:";

export interface RepairOptions {
    /** The free repair of a fresh build. */
    automatic?: true;
    /** Someone pressed the button and waits for an answer, so a refusal is explained. */
    isClicked?: true;
}

export const isAutoRepair = (message: { displayContent?: string } | undefined): boolean =>
    Boolean(message?.displayContent?.startsWith(AUTO_REPAIR_LABEL));

/** Live reload reports a half-written page for a moment. */
const PAGE_SETTLE_MS = 2_500;
/** A backend is looked at 3 and 10 seconds after the start, and may still be starting at the first look. */
const BACKEND_SETTLE_MS = 9_000;

/** How long a crash must last before it is repaired, or null for an error that isn't a crash of the code. */
export function repairWait(error: ErrorInfo | null, project: FileData): number | null {
    if (!error) return null;
    if (/^(server\.js crashed|Python app error) on port/.test(error.message)) return BACKEND_SETTLE_MS;
    if (!error.isCrash) return null;
    const missing = error.message.match(/Failed to resolve import "([^"]+)"/)?.[1];
    const isInstalling = missing && Object.keys(project.dependencies ?? {}).some((name) => missing === name || missing.startsWith(`${name}/`));
    return isInstalling ? null : PAGE_SETTLE_MS;
}

/** The build that may still be repaired, also after a refresh. A later save of any kind makes it outdated. */
export interface FreshBuild {
    workspaceId: string;
    /** The save counter of the project right after the build. */
    version: number;
    at: number;
}

const KEY = "zephyre:fresh-build";
/** A little less than the server allows, so that it isn't asked in vain. */
const FRESH_MS = 9 * 60_000;

export function rememberFreshBuild(build: FreshBuild | null): void {
    try {
        if (build) sessionStorage.setItem(KEY, JSON.stringify(build));
        else sessionStorage.removeItem(KEY);
    } catch {
        // Without storage only a refresh in between is missed.
    }
}

export function recallFreshBuild(workspaceId: string, version: number): FreshBuild | null {
    try {
        const build = JSON.parse(sessionStorage.getItem(KEY) ?? "null") as FreshBuild | null;
        return build?.workspaceId === workspaceId && build.version === version && isFresh(build) ? build : null;
    } catch {
        return null;
    }
}

export const isFresh = (build: FreshBuild): boolean => Date.now() - build.at < FRESH_MS;
