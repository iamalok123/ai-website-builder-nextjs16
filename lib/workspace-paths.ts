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

/**
 * Determines whether workspace files represent a Python backend/app or a React/Node project.
 */
export function detectWorkspaceStack(
    files?: Record<string, { code?: string }> | null
): "python" | "react-node" {
    if (!files) return "react-node";
    const paths = Object.keys(files);
    const hasPython = paths.some(
        (p) => p.endsWith(".py") || p.includes("requirements.txt")
    );
    return hasPython ? "python" : "react-node";
}
