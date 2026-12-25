/**
 * Deterministic auto-fixers that run on generated code in milliseconds, before
 * any (slow, quota-consuming) LLM repair. Each fixer is conservative: it only
 * rewrites code it can prove is wrong, and it reports what it changed.
 */
import lucideData from "@/lib/data/lucide-icon-names.json";
import { fixMissingImports } from "@/lib/missing-imports";

export interface AutofixChange {
    path: string;
    fix: "react-import" | "missing-import" | "lucide-icon" | "import-path" | "dependency";
    detail: string;
}

const VALID_LUCIDE = new Set<string>((lucideData as { names: string[] }).names);

/** Brand icons were removed from lucide 1.x; map them to neutral icons. */
const LUCIDE_BRAND_FALLBACKS: Record<string, string> = {
    Github: "Code2",
    GitHub: "Code2",
    Gitlab: "GitBranch",
    Twitter: "AtSign",
    Facebook: "Users",
    Instagram: "Camera",
    Linkedin: "Briefcase",
    LinkedIn: "Briefcase",
    Youtube: "Play",
    YouTube: "Play",
    Dribbble: "Globe",
    Figma: "PenTool",
    Slack: "MessageSquare",
    Twitch: "Video",
    Chrome: "Globe",
    Codepen: "Code",
    Framer: "Layers",
    Trello: "LayoutGrid",
    Discord: "MessageCircle",
    Tiktok: "Music",
    TikTok: "Music",
    Pinterest: "Pin",
    Whatsapp: "MessageCircle",
    WhatsApp: "MessageCircle",
    Spotify: "Music",
    Apple: "Smartphone",
};

const LUCIDE_DEFAULT_FALLBACK = "Circle";

function levenshtein(a: string, b: string, max: number): number {
    if (Math.abs(a.length - b.length) > max) return max + 1;
    const prev = new Array(b.length + 1).fill(0).map((_, i) => i);
    for (let i = 1; i <= a.length; i++) {
        let diagonal = prev[0];
        prev[0] = i;
        let rowMin = prev[0];
        for (let j = 1; j <= b.length; j++) {
            const temp = prev[j];
            prev[j] = Math.min(prev[j] + 1, prev[j - 1] + 1, diagonal + (a[i - 1] === b[j - 1] ? 0 : 1));
            diagonal = temp;
            rowMin = Math.min(rowMin, prev[j]);
        }
        if (rowMin > max) return max + 1;
    }
    return prev[b.length];
}

/** Picks a valid lucide export for an invalid name, or null if it is already valid. */
export function resolveLucideIcon(name: string): string | null {
    if (VALID_LUCIDE.has(name)) return null;
    const brand = LUCIDE_BRAND_FALLBACKS[name] ?? LUCIDE_BRAND_FALLBACKS[name.replace(/Icon$/, "")];
    if (brand && VALID_LUCIDE.has(brand)) return brand;
    const stripped = name.replace(/Icon$/, "");
    if (VALID_LUCIDE.has(stripped)) return stripped;
    let best: string | null = null;
    let bestDistance = 3;
    for (const candidate of VALID_LUCIDE) {
        if (candidate.endsWith("Icon")) continue;
        const d = levenshtein(stripped.toLowerCase(), candidate.toLowerCase(), bestDistance);
        if (d < bestDistance) {
            bestDistance = d;
            best = candidate;
            if (d === 0) break;
        }
    }
    return best ?? LUCIDE_DEFAULT_FALLBACK;
}

const LUCIDE_IMPORT = /import\s*\{([^}]*)\}\s*from\s*(['"])lucide-react\2\s*;?/g;

/**
 * Rewrites invalid lucide imports as aliases (`{ Github }` → `{ Code2 as Github }`)
 * so the JSX that uses them needs no change.
 */
export function fixLucideImports(code: string): { code: string; renamed: Array<[string, string]> } {
    const renamed: Array<[string, string]> = [];
    const next = code.replace(LUCIDE_IMPORT, (whole, specifiers: string, quote: string) => {
        let changed = false;
        const parts = specifiers
            .split(",")
            .map((s) => s.trim())
            .filter(Boolean)
            .map((spec) => {
                const [imported, local] = spec.split(/\s+as\s+/).map((x) => x.trim());
                if (!imported || imported.startsWith("type ")) return spec;
                const replacement = resolveLucideIcon(imported);
                if (!replacement) return spec;
                changed = true;
                renamed.push([imported, replacement]);
                return `${replacement} as ${local || imported}`;
            });
        if (!changed) return whole;
        return `import { ${parts.join(", ")} } from ${quote}lucide-react${quote};`;
    });
    return { code: next, renamed };
}

const REACT_NAMED = [
    "useState",
    "useEffect",
    "useMemo",
    "useRef",
    "useCallback",
    "useReducer",
    "useContext",
    "useLayoutEffect",
    "useId",
    "useTransition",
    "useDeferredValue",
    "useSyncExternalStore",
    "useOptimistic",
    "useActionState",
    "createContext",
    "forwardRef",
    "memo",
    "lazy",
    "Suspense",
    "Fragment",
    "startTransition",
] as const;

function importedBindings(code: string): Set<string> {
    const names = new Set<string>();
    for (const m of code.matchAll(/import\s{1,20}([^\s'";][^'";]{0,3000}?)\s{1,20}from\s{1,20}['"][^'"]+['"]/g)) {
        const clause = m[1];
        const named = clause.match(/\{([^}]*)\}/);
        if (named) {
            for (const spec of named[1].split(",")) {
                const local = spec.trim().split(/\s+as\s+/).pop()?.trim();
                if (local) names.add(local.replace(/^type\s+/, ""));
            }
        }
        const def = clause.replace(/\{[^}]*\}/, "").split(",")[0]?.trim();
        if (def && !def.startsWith("*")) names.add(def);
        const ns = clause.match(/\*\s+as\s+(\w+)/);
        if (ns) names.add(ns[1]);
    }
    return names;
}

/** Adds missing React named imports (useState etc.) that the file uses but never imports. */
export function fixReactImports(code: string): { code: string; added: string[] } {
    const bound = importedBindings(code);
    const missing = REACT_NAMED.filter((name) => {
        if (bound.has(name)) return false;
        const used =
            new RegExp(`(?<![\\w.$])${name}\\s*[(<]`).test(code) || new RegExp(`<\\/?${name}[\\s>]`).test(code);
        if (!used) return false;
        const declared = new RegExp(`(?:const|let|var|function|class)\\s+${name}\\b`).test(code);
        return !declared;
    });
    if (missing.length === 0) return { code, added: [] };

    const reactImport = code.match(/import\s{1,20}([^\s'";][^'";]{0,3000}?)\s{1,20}from\s{1,20}(['"])react\2\s{0,20};?/);
    if (reactImport) {
        const clause = reactImport[1];
        let newClause: string;
        if (/\{[^}]*\}/.test(clause)) {
            newClause = clause.replace(/\{([^}]*)\}/, (_w, inner: string) => {
                const existing = inner.split(",").map((s) => s.trim()).filter(Boolean);
                return `{ ${[...existing, ...missing].join(", ")} }`;
            });
        } else if (clause.trim().startsWith("*")) {
            return { code: `import { ${missing.join(", ")} } from "react";\n${code}`, added: [...missing] };
        } else {
            newClause = `${clause.trim()}, { ${missing.join(", ")} }`;
        }
        return {
            code: code.replace(reactImport[0], `import ${newClause} from "react";`),
            added: [...missing],
        };
    }
    return { code: `import { ${missing.join(", ")} } from "react";\n${code}`, added: [...missing] };
}

const SOURCE_EXTENSIONS = [".jsx", ".js", ".tsx", ".ts", ".json", ".css", ".scss"];

function dirname(path: string): string {
    return path.slice(0, path.lastIndexOf("/")) || "/";
}

function joinPath(base: string, rel: string): string {
    const parts = base.split("/").filter(Boolean);
    for (const seg of rel.split("/")) {
        if (seg === "..") parts.pop();
        else if (seg && seg !== ".") parts.push(seg);
    }
    return "/" + parts.join("/");
}

/** Resolves a relative or "@/..." specifier to an existing workspace path, or null. */
export function resolveWorkspaceImport(fromPath: string, specifier: string, files: Set<string>): string | null {
    let base: string;
    if (specifier.startsWith("@/")) base = joinPath("/src", specifier.slice(2));
    else if (specifier.startsWith(".")) base = joinPath(dirname(fromPath), specifier);
    else return null;
    if (files.has(base)) return base;
    for (const ext of SOURCE_EXTENSIONS) if (files.has(base + ext)) return base + ext;
    for (const ext of SOURCE_EXTENSIONS) if (files.has(`${base}/index${ext}`)) return `${base}/index${ext}`;
    return null;
}

function stripExt(p: string): string {
    return p.replace(/\.(jsx?|tsx?)$/, "");
}

/**
 * Repairs local imports that point at a missing file when exactly one file in
 * the project has the same name (case-insensitive), e.g. "./components/header"
 * → "@/components/Header".
 */
export function fixLocalImportPaths(
    fromPath: string,
    code: string,
    files: Set<string>
): { code: string; fixed: Array<[string, string]> } {
    const fixed: Array<[string, string]> = [];
    const byName = new Map<string, string[]>();
    for (const f of files) {
        const name = stripExt(f.slice(f.lastIndexOf("/") + 1)).toLowerCase();
        byName.set(name, [...(byName.get(name) ?? []), f]);
    }

    const next = code.replace(
        /(\bfrom\s+|\bimport\s*\(\s*|\bimport\s+)(['"])((?:\.{1,2}\/|@\/)[^'"]+)\2/g,
        (whole, prefix: string, quote: string, spec: string) => {
            if (resolveWorkspaceImport(fromPath, spec, files)) return whole;
            const wanted = stripExt(spec.slice(spec.lastIndexOf("/") + 1)).toLowerCase();
            const candidates = (byName.get(wanted) ?? []).filter((c) => c !== fromPath);
            if (candidates.length !== 1 || !candidates[0].startsWith("/src/")) return whole;
            const target = candidates[0];
            const keepExt = /\.(css|scss|json)$/.test(target);
            const newSpec = "@/" + (keepExt ? target.slice(5) : stripExt(target.slice(5)));
            fixed.push([spec, newSpec]);
            return `${prefix}${quote}${newSpec}${quote}`;
        }
    );
    return { code: next, fixed };
}

const NODE_BUILTINS = new Set([
    "fs", "path", "url", "http", "https", "crypto", "os", "events", "stream", "util", "child_process",
    "zlib", "buffer", "querystring", "net", "tls", "dns", "readline", "assert", "timers", "worker_threads",
]);

/** Bare package names imported anywhere in the project. */
export function collectBareImports(files: Record<string, { code: string }>): Set<string> {
    const pkgs = new Set<string>();
    for (const [path, file] of Object.entries(files)) {
        if (!/\.(jsx?|tsx?|mjs|cjs)$/.test(path)) continue;
        for (const m of (file.code ?? "").matchAll(/(?:\bfrom\s+|\bimport\s*\(\s*|\bimport\s+|\brequire\s*\(\s*)['"]([^'".][^'"]*)['"]/g)) {
            const spec = m[1];
            if (spec.startsWith("@/") || spec.startsWith("node:") || spec.startsWith("/") || spec.startsWith("http")) continue;
            const parts = spec.split("/");
            const name = spec.startsWith("@") ? parts.slice(0, 2).join("/") : parts[0];
            if (name && !NODE_BUILTINS.has(name)) pkgs.add(name);
        }
    }
    return pkgs;
}

/**
 * Runs every file-level fixer on JS/JSX files. Dependency discovery is returned
 * separately because validating packages needs the network.
 */
export function runAutofixers(files: Record<string, { code: string }>): {
    files: Record<string, { code: string }>;
    changes: AutofixChange[];
} {
    const out: Record<string, { code: string }> = { ...files };
    const changes: AutofixChange[] = [];
    const pathSet = new Set(Object.keys(files));

    for (const [path, file] of Object.entries(files)) {
        if (!/\.(jsx?|tsx?)$/.test(path) || typeof file?.code !== "string") continue;
        if (path === "/server.js" || path === "/vite.config.js") continue;
        let code = file.code;

        const lucide = fixLucideImports(code);
        code = lucide.code;
        for (const [from, to] of lucide.renamed) {
            changes.push({ path, fix: "lucide-icon", detail: `${from} → ${to}` });
        }

        if (/\.(jsx|tsx)$/.test(path) || /<[A-Za-z]/.test(code)) {
            const react = fixReactImports(code);
            code = react.code;
            if (react.added.length > 0) {
                changes.push({ path, fix: "react-import", detail: react.added.join(", ") });
            }
        }

        if (path.startsWith("/src/")) {
            const missing = fixMissingImports(path, code, files);
            code = missing.code;
            if (missing.added.length > 0) {
                changes.push({ path, fix: "missing-import", detail: missing.added.join(", ") });
            }
        }

        const paths = fixLocalImportPaths(path, code, pathSet);
        code = paths.code;
        for (const [from, to] of paths.fixed) {
            changes.push({ path, fix: "import-path", detail: `${from} → ${to}` });
        }

        if (code !== file.code) out[path] = { code };
    }
    return { files: out, changes };
}
