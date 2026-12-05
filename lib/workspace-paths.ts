/**
 * Canonicalizes workspace file paths so root entrypoints and directories
 * consistently map to `/src/...` across AI parsing, E2B sync, and UI state.
 */
export function canonicalizeWorkspacePath(rawPath: string): string {
    let clean = rawPath.trim();
    if (!clean.startsWith("/")) {
        clean = "/" + clean;
    }

    if (clean === "/App.jsx" || clean === "/App.js" || clean === "/App.tsx") {
        return "/src/App.jsx";
    }
    if (clean.startsWith("/components/")) {
        return "/src/components/" + clean.slice("/components/".length);
    }
    if (clean.startsWith("/hooks/")) {
        return "/src/hooks/" + clean.slice("/hooks/".length);
    }
    if (clean.startsWith("/lib/")) {
        return "/src/lib/" + clean.slice("/lib/".length);
    }

    return clean;
}

/**
 * Converts any workspace path into a leading-slash-free canonical relative path
 * suitable for writing inside `/home/user/app` inside an E2B sandbox.
 */
export function toSandboxRelativePath(rawPath: string): string {
    return canonicalizeWorkspacePath(rawPath).replace(/^\/+/, "");
}
