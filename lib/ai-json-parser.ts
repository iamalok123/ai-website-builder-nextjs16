import { findRegistryComponentByImportPath } from "@/lib/design-registry";
import { ensureStarterKitFiles } from "@/lib/starter-kit";
import * as babelParser from "@babel/parser";
import { jsonrepair } from "jsonrepair";
import {
    STANDARD_TAILWIND_CSS,
    STANDARD_VITE_CONFIG,
    ZEPHYRE_ERROR_BRIDGE_SCRIPT,
    isStandardCompatibleViteConfig,
    mergeStandardPackageJson,
    normalizeCssForTailwindV4,
    stripTailwindCdnScript,
} from "./e2b-scripts";
import { canonicalizeWorkspacePath } from "./workspace-paths";

export interface FilePatch {
    search: string;
    replace: string;
}

export interface FileChange {
    code?: string;
    patches?: FilePatch[];
}

export interface ParsedLlmResponse {
    assistantMessage: string;
    title?: string;
    files: Record<string, FileChange>;
    dependencies?: Record<string, string>;
}

/**
 * Standard utility file providing the canonical `cn` helper
 */
export const STANDARD_UTILS_CODE = `import { clsx } from "clsx";
import { twMerge } from "tailwind-merge";

export function cn(...inputs) {
  return twMerge(clsx(inputs));
}
`;

/**
 * Generates a standard README.md for the generated project
 */
export function generateReadme(title: string, hasServer: boolean): string {
    return `# ${title || "Zephyre Web Application"}

A production-grade, modular web application built with React 19, Tailwind CSS, and Vite.

## Architecture

- \`/src/App.jsx\` - Main application root & view router
- \`/src/components/\` - Modular, reusable feature components
- \`/src/components/ui/\` - Accessible UI primitives (Button, Card, Badge, Modal, etc.)
- \`/src/hooks/\` - Custom React hooks for state and side-effects
- \`/src/lib/utils.js\` - Utility functions (class merging, formatters)
${hasServer ? "- `/server.js` - Express backend with file-based persistence (`database.json`)\n" : ""}
- \`/vite.config.js\` - Vite configuration with HMR and polling

## Getting Started

1. Install dependencies:
   \`\`\`bash
   npm install
   \`\`\`

2. Run development server:
   \`\`\`bash
   npm run dev
   \`\`\`
`;
}

/**
 * Applies a single search-and-replace patch block to source code.
 * Uses exact matching, line-ending agnostic matching, and trimmed indentation matching.
 * Never corrupts the original file if the target block is not found.
 */
export function applyPatch(
    original: string,
    patch: { search: string; replace: string }
): { success: boolean; code: string } {
    if (!patch || typeof patch.search !== "string" || typeof patch.replace !== "string") {
        return { success: false, code: original };
    }

    const search = patch.search;
    const replace = patch.replace;

    // Strategy 1: Exact string match
    if (original.includes(search)) {
        return {
            success: true,
            code: original.replace(search, replace),
        };
    }

    // Strategy 2: Line-ending agnostic match (normalize \r\n to \n)
    const normOrig = original.replace(/\r\n/g, "\n");
    const normSearch = search.replace(/\r\n/g, "\n");
    const normReplace = replace.replace(/\r\n/g, "\n");

    if (normOrig.includes(normSearch)) {
        return {
            success: true,
            code: normOrig.replace(normSearch, normReplace),
        };
    }

    // Strategy 3: Trimmed line matching (handles indentation variations)
    const origLines = normOrig.split("\n");
    const searchLines = normSearch.split("\n");

    if (searchLines.length > 0) {
        let sStart = 0;
        while (sStart < searchLines.length && searchLines[sStart].trim() === "") sStart++;
        let sEnd = searchLines.length - 1;
        while (sEnd >= sStart && searchLines[sEnd].trim() === "") sEnd--;

        const trimmedSearch = searchLines.slice(sStart, sEnd + 1);
        if (trimmedSearch.length > 0) {
            for (let i = 0; i <= origLines.length - trimmedSearch.length; i++) {
                let match = true;
                for (let j = 0; j < trimmedSearch.length; j++) {
                    if (origLines[i + j].trim() !== trimmedSearch[j].trim()) {
                        match = false;
                        break;
                    }
                }
                if (match) {
                    const origIndentMatch = origLines[i].match(/^\s*/);
                    const origIndent = origIndentMatch ? origIndentMatch[0] : "";
                    const searchIndentMatch = trimmedSearch[0].match(/^\s*/);
                    const searchIndent = searchIndentMatch ? searchIndentMatch[0] : "";

                    const replaceLines = normReplace.split("\n").map((line) => {
                        if (line.startsWith(searchIndent)) {
                            return origIndent + line.slice(searchIndent.length);
                        }
                        return line;
                    });

                    const newLines = [
                        ...origLines.slice(0, i),
                        ...replaceLines,
                        ...origLines.slice(i + trimmedSearch.length),
                    ];

                    return {
                        success: true,
                        code: newLines.join("\n"),
                    };
                }
            }
        }
    }

    // If no match found, do NOT mutate original code
    return { success: false, code: original };
}

/**
 * Normalizes all file paths and changes:
 * - Ensures leading slash
 * - Eliminates duplicate root /App.jsx by canonicalizing to /src/App.jsx
 * - Normalizes root /components/* into /src/components/*
 * - Preserves both full-code entries and search/replace patch arrays
 */
export function normalizeFileChanges(
    files: Record<string, FileChange | { code: string }>
): Record<string, FileChange> {
    const normalized: Record<string, FileChange> = {};

    const cleanEntries: [string, FileChange | { code: string }][] = [];
    for (const [rawPath, fileObj] of Object.entries(files)) {
        if (!fileObj) continue;
        const hasPatches = "patches" in fileObj && Array.isArray(fileObj.patches) && fileObj.patches.length > 0;
        if (typeof fileObj.code !== "string" && !hasPatches) {
            continue;
        }
        const trimmed = rawPath.trim();
        cleanEntries.push([trimmed.startsWith("/") ? trimmed : "/" + trimmed, fileObj]);
    }

    // Process canonical /src/... entries after legacy root aliases so canonical paths always take precedence
    cleanEntries.sort(([a], [b]) => {
        const aCanon = canonicalizeWorkspacePath(a) === a ? 1 : 0;
        const bCanon = canonicalizeWorkspacePath(b) === b ? 1 : 0;
        return aCanon - bCanon;
    });

    for (const [prefixedPath, fileObj] of cleanEntries) {
        const clean = canonicalizeWorkspacePath(prefixedPath);

        if (typeof fileObj.code === "string") {
            let code = fileObj.code;
            // Clean up accidental LLM escape artifacts in JSX code (e.g. `\ />` or `\ >`)
            if (clean.endsWith(".jsx") || clean.endsWith(".tsx") || clean.endsWith(".js") || clean.endsWith(".ts")) {
                code = code.replace(/\\\s*(\/?>)/g, " $1");
            }

            // Guarantee server.js never binds to port 3000 (which belongs to Vite)
            if (clean === "/server.js") {
                code = code
                    .replace(/const\s+PORT\s*=\s*process\.env\.PORT\s*\|\|\s*\d+/g, "const PORT = process.env.BACKEND_PORT || 3001")
                    .replace(/const\s+PORT\s*=\s*3000\b/g, "const PORT = 3001")
                    .replace(/app\.listen\(\s*3000\s*,/g, "app.listen(3001,");
            }

            normalized[clean] = { code };
        } else if ("patches" in fileObj && Array.isArray(fileObj.patches)) {
            normalized[clean] = { patches: fileObj.patches };
        }
    }

    return normalized;
}

/**
 * Legacy wrapper: Normalizes file paths and returns strictly Record<string, { code: string }>.
 */
export function normalizeFilePaths(
    files: Record<string, FileChange | { code: string }>
): Record<string, { code: string }> {
    const changes = normalizeFileChanges(files);
    const result: Record<string, { code: string }> = {};
    for (const [path, obj] of Object.entries(changes)) {
        if (typeof obj.code === "string") {
            result[path] = { code: obj.code };
        }
    }
    return result;
}

export interface StreamedFileChange {
    path: string;
    code: string;
}

/**
 * Normalizes LLM-generated code for a canonical workspace file path
 * (fixing escaped JSX closing tags and pinning sandbox Express backend ports).
 */
function normalizeGeneratedFileCode(cleanPath: string, rawCode: string): string {
    let code = rawCode;
    if (
        cleanPath.endsWith(".jsx") ||
        cleanPath.endsWith(".tsx") ||
        cleanPath.endsWith(".js") ||
        cleanPath.endsWith(".ts")
    ) {
        code = code.replace(/\\\s*(\/?>)/g, " $1");
    }
    if (cleanPath === "/server.js") {
        code = code
            .replace(/const\s+PORT\s*=\s*process\.env\.PORT\s*\|\|\s*\d+/g, "const PORT = process.env.BACKEND_PORT || 3001")
            .replace(/const\s+PORT\s*=\s*3000\b/g, "const PORT = 3001")
            .replace(/app\.listen\(\s*3000\s*,/g, "app.listen(3001,");
    }
    return code;
}

/**
 * Merges incoming LLM file changes (both full files and surgical patch blocks)
 * into an existing codebase and returns a fully normalized file map.
 */
export function applyFileChanges(
    existingFiles: Record<string, { code: string }>,
    incomingChanges: Record<string, FileChange | { code: string }>
): Record<string, { code: string }> {
    const result: Record<string, { code: string }> = { ...existingFiles };

    for (const [rawPath, change] of Object.entries(incomingChanges)) {
        if (!change) continue;
        const cleanPath = canonicalizeWorkspacePath(rawPath);

        // Case 1: Full code replacement or brand new file
        if (typeof change.code === "string") {
            result[cleanPath] = { code: normalizeGeneratedFileCode(cleanPath, change.code) };
        }
        // Case 2: Patch search/replace array
        else if ("patches" in change && Array.isArray(change.patches) && change.patches.length > 0) {
            const currentCode = result[cleanPath]?.code || "";
            let patchedCode = currentCode;
            for (const patch of change.patches) {
                const patchResult = applyPatch(patchedCode, patch);
                if (patchResult.success) {
                    patchedCode = patchResult.code;
                } else {
                    console.warn(`[Patch Engine] Could not match search block in ${cleanPath}:`, patch.search.slice(0, 80));
                }
            }
            result[cleanPath] = { code: patchedCode };
        }
    }

    return normalizeFilePaths(result);
}

export interface FileSyntaxError {
    path: string;
    message: string;
    line?: number;
    column?: number;
}

/**
 * Shallow-walks statements inside a function body (without descending into nested
 * functions/callbacks such as useState/useEffect) to verify whether the component
 * itself contains at least one non-empty return statement.
 */
function hasDirectNonEmptyReturn(node: unknown): boolean {
    if (!node || typeof node !== "object") return false;
    const obj = node as Record<string, unknown>;
    const type = obj.type as string | undefined;
    if (!type) return false;

    // Do not cross into nested callbacks or inner helper functions
    if (
        type === "FunctionDeclaration" ||
        type === "FunctionExpression" ||
        type === "ArrowFunctionExpression" ||
        type === "ClassDeclaration" ||
        type === "ClassExpression"
    ) {
        return false;
    }

    if (type === "ReturnStatement") {
        const arg = obj.argument as Record<string, unknown> | null | undefined;
        if (!arg) return false;
        if (arg.type === "Identifier" && arg.name === "undefined") return false;
        if (arg.type === "NullLiteral") return false;
        return true;
    }

    for (const [key, val] of Object.entries(obj)) {
        if (key === "type" || key === "loc" || key === "start" || key === "end" || key === "extra") continue;
        if (Array.isArray(val)) {
            for (const item of val) {
                if (hasDirectNonEmptyReturn(item)) return true;
            }
        } else if (val && typeof val === "object") {
            if (hasDirectNonEmptyReturn(val)) return true;
        }
    }
    return false;
}

/**
 * Verifies that the default-exported root React App component actually returns
 * renderable UI (catching cases where LLM truncation + brace closing leaves an empty function body).
 */
function checkRootAppCompleteness(
    ast: ReturnType<typeof babelParser.parse>,
    path: string,
    code: string
): FileSyntaxError | null {
    const body = ast.program?.body ?? [];
    const expDefault = body.find((n) => n.type === "ExportDefaultDeclaration");
    if (!expDefault || expDefault.type !== "ExportDefaultDeclaration") {
        return { path, message: "Root App component is missing a default export" };
    }

    let targetDecl: Record<string, unknown> | null = expDefault.declaration as unknown as Record<string, unknown>;
    if (targetDecl?.type === "Identifier") {
        const targetName = targetDecl.name as string;
        for (const stmt of body) {
            if (stmt.type === "FunctionDeclaration" && stmt.id?.name === targetName) {
                targetDecl = stmt as unknown as Record<string, unknown>;
                break;
            }
            if (stmt.type === "VariableDeclaration") {
                const match = stmt.declarations.find(
                    (d) => d.id.type === "Identifier" && d.id.name === targetName && d.init
                );
                if (match?.init) {
                    targetDecl = match.init as unknown as Record<string, unknown>;
                    break;
                }
            }
        }
    }

    if (
        targetDecl &&
        (targetDecl.type === "FunctionDeclaration" ||
            targetDecl.type === "FunctionExpression" ||
            targetDecl.type === "ArrowFunctionExpression")
    ) {
        const fnBody = targetDecl.body as Record<string, unknown> | undefined;
        if (fnBody?.type === "BlockStatement") {
            const stmts = (fnBody.body as unknown[]) || [];
            const hasReturn = stmts.some((stmt) => hasDirectNonEmptyReturn(stmt));
            if (!hasReturn) {
                return {
                    path,
                    message: "Root App component has no return statement (truncated before JSX return tree)",
                };
            }
        }
    }

    if (!code.includes("<") && !code.includes("createElement")) {
        return {
            path,
            message: "Root App component contains no JSX or React element rendering",
        };
    }

    return null;
}

/**
 * Checks whether a JavaScript/JSX/TypeScript snippet parses cleanly using Babel's parser
 * (matching Vite's @vitejs/plugin-react AST parser).
 */
export function isJsSyntaxValid(code: string, filePath = "/file.jsx"): boolean {
    if (typeof code !== "string") return false;
    try {
        const lower = filePath.toLowerCase();
        const plugins: babelParser.ParserPlugin[] = lower.endsWith(".tsx")
            ? ["typescript", "jsx"]
            : lower.endsWith(".ts")
            ? ["typescript"]
            : ["jsx"];
        babelParser.parse(code, { sourceType: "unambiguous", plugins });
        return true;
    } catch {
        return false;
    }
}

interface ParsedImportRef {
    specifier: string;
    kind: "default" | "named" | "namespace" | "side-effect";
    importedName?: string;
    line?: number;
    column?: number;
}

interface ParsedModuleInfo {
    hasDefault: boolean;
    named: Set<string>;
    reExportsAll: string[];
    isCommonJs: boolean;
    imports: ParsedImportRef[];
}

const IMPORT_RESOLUTION_EXTENSIONS = [".jsx", ".js", ".tsx", ".ts", ".mjs", ".cjs", ".json", ".css"];
const IMPORT_INDEX_CANDIDATES = ["/index.jsx", "/index.js", "/index.tsx", "/index.ts"];
const IGNORED_ASSET_EXTENSION_RE = /\.(?:png|jpe?g|gif|webp|svg|ico|woff2?|ttf|eot|mp3|mp4|webm|pdf)$/i;

/**
 * Resolves a relative import/export specifier (`./...` or `../...`) against known workspace file keys.
 */
function resolveRelativeWorkspaceImport(
    fromPath: string,
    specifier: string,
    workspaceKeys: Set<string>
): string | null {
    // "@/x" is the Vite alias for "/src/x"
    if (specifier.startsWith("@/")) {
        return resolveRelativeWorkspaceImport("/src/index.js", `./${specifier.slice(2)}`, workspaceKeys);
    }
    const dir = fromPath.includes("/") ? fromPath.slice(0, fromPath.lastIndexOf("/")) : "";
    const rawJoined = specifier.startsWith("./")
        ? `${dir}/${specifier.slice(2)}`
        : `${dir}/${specifier}`;
    const parts = rawJoined.split("/").filter(Boolean);
    const stack: string[] = [];
    for (const part of parts) {
        if (part === ".") continue;
        if (part === "..") stack.pop();
        else stack.push(part);
    }
    const normalized = "/" + stack.join("/");

    if (workspaceKeys.has(normalized)) return normalized;

    for (const ext of IMPORT_RESOLUTION_EXTENSIONS) {
        const candidate = `${normalized}${ext}`;
        if (workspaceKeys.has(candidate)) return candidate;
    }

    for (const idxSuffix of IMPORT_INDEX_CANDIDATES) {
        const candidate = `${normalized}${idxSuffix}`;
        if (workspaceKeys.has(candidate)) return candidate;
    }

    return null;
}

function getAstNodeName(node: unknown): string | null {
    if (!node || typeof node !== "object") return null;
    const obj = node as { type?: string; name?: string; value?: string };
    if (obj.type === "Identifier" && typeof obj.name === "string") return obj.name;
    if (obj.type === "StringLiteral" && typeof obj.value === "string") return obj.value;
    return null;
}

function collectPatternIdentifiers(pattern: unknown, out: Set<string>): void {
    if (!pattern || typeof pattern !== "object") return;
    const node = pattern as Record<string, unknown>;
    switch (node.type) {
        case "Identifier":
            if (typeof node.name === "string") out.add(node.name);
            break;
        case "ObjectPattern":
            if (Array.isArray(node.properties)) {
                for (const prop of node.properties as Record<string, unknown>[]) {
                    collectPatternIdentifiers(
                        prop?.type === "RestElement" ? prop.argument : prop?.value,
                        out
                    );
                }
            }
            break;
        case "ArrayPattern":
            if (Array.isArray(node.elements)) {
                for (const el of node.elements) {
                    collectPatternIdentifiers(el, out);
                }
            }
            break;
        case "RestElement":
            collectPatternIdentifiers(node.argument, out);
            break;
        case "AssignmentPattern":
            collectPatternIdentifiers(node.left, out);
            break;
    }
}

function extractModuleInfo(
    ast: ReturnType<typeof babelParser.parse>,
    code: string
): ParsedModuleInfo {
    const info: ParsedModuleInfo = {
        hasDefault: false,
        named: new Set<string>(),
        reExportsAll: [],
        isCommonJs: false,
        imports: [],
    };

    const body = (ast.program?.body ?? []) as unknown as Record<string, unknown>[];

    for (const node of body) {
        const nodeType = node.type as string | undefined;

        if (nodeType === "ExportDefaultDeclaration") {
            info.hasDefault = true;
            continue;
        }

        if (nodeType === "ExportAllDeclaration") {
            const source = node.source as { value?: string; loc?: { start?: { line?: number; column?: number } } } | undefined;
            if (typeof source?.value === "string") {
                info.reExportsAll.push(source.value);
                info.imports.push({
                    specifier: source.value,
                    kind: "side-effect",
                    line: source.loc?.start?.line,
                    column: source.loc?.start?.column,
                });
            }
            continue;
        }

        if (nodeType === "ExportNamedDeclaration") {
            const decl = node.declaration as Record<string, unknown> | null | undefined;
            if (decl) {
                if (decl.type === "VariableDeclaration" && Array.isArray(decl.declarations)) {
                    for (const d of decl.declarations as { id?: unknown }[]) {
                        collectPatternIdentifiers(d?.id, info.named);
                    }
                } else {
                    const declName = getAstNodeName(decl.id);
                    if (declName) info.named.add(declName);
                }
            }

            const specifiers = node.specifiers as Record<string, unknown>[] | undefined;
            const source = node.source as { value?: string } | null | undefined;
            if (Array.isArray(specifiers)) {
                for (const spec of specifiers) {
                    const exportedName = getAstNodeName(spec.exported);
                    if (spec.type === "ExportDefaultSpecifier" || exportedName === "default") {
                        info.hasDefault = true;
                    } else if (exportedName) {
                        info.named.add(exportedName);
                    }

                    if (typeof source?.value === "string" && spec.type === "ExportSpecifier") {
                        const localName = getAstNodeName(spec.local);
                        if (localName) {
                            const loc = spec.loc as { start?: { line?: number; column?: number } } | undefined;
                            info.imports.push({
                                specifier: source.value,
                                kind: localName === "default" ? "default" : "named",
                                importedName: localName,
                                line: loc?.start?.line,
                                column: loc?.start?.column,
                            });
                        }
                    }
                }
            } else if (typeof source?.value === "string") {
                const loc = (node.source as { loc?: { start?: { line?: number; column?: number } } })?.loc;
                info.imports.push({
                    specifier: source.value,
                    kind: "side-effect",
                    line: loc?.start?.line,
                    column: loc?.start?.column,
                });
            }
            continue;
        }

        if (nodeType === "ImportDeclaration") {
            if (node.importKind === "type") continue;
            const source = node.source as { value?: string } | undefined;
            const specifier = source?.value;
            if (typeof specifier !== "string") continue;

            const loc = node.loc as { start?: { line?: number; column?: number } } | undefined;
            const specifiers = (node.specifiers as Record<string, unknown>[] | undefined) ?? [];

            if (specifiers.length === 0) {
                info.imports.push({
                    specifier,
                    kind: "side-effect",
                    line: loc?.start?.line,
                    column: loc?.start?.column,
                });
                continue;
            }

            for (const spec of specifiers) {
                if (spec.importKind === "type") continue;
                const specLoc = (spec.loc as { start?: { line?: number; column?: number } } | undefined) ?? loc;
                if (spec.type === "ImportDefaultSpecifier") {
                    info.imports.push({
                        specifier,
                        kind: "default",
                        line: specLoc?.start?.line,
                        column: specLoc?.start?.column,
                    });
                } else if (spec.type === "ImportNamespaceSpecifier") {
                    info.imports.push({
                        specifier,
                        kind: "namespace",
                        line: specLoc?.start?.line,
                        column: specLoc?.start?.column,
                    });
                } else if (spec.type === "ImportSpecifier") {
                    const importedName = getAstNodeName(spec.imported);
                    if (importedName) {
                        info.imports.push({
                            specifier,
                            kind: importedName === "default" ? "default" : "named",
                            importedName,
                            line: specLoc?.start?.line,
                            column: specLoc?.start?.column,
                        });
                    }
                }
            }
        }
    }

    if (!info.hasDefault && info.named.size === 0) {
        if (/\bmodule\.exports\b/.test(code) || /\bexports\.[A-Za-z_$]/.test(code)) {
            info.isCommonJs = true;
        }
    }

    return info;
}

function hasResolvedNamedExport(
    targetPath: string,
    exportName: string,
    moduleMap: Map<string, ParsedModuleInfo>,
    workspaceKeys: Set<string>,
    visited: Set<string> = new Set()
): boolean {
    if (visited.has(targetPath)) return false;
    visited.add(targetPath);

    const mod = moduleMap.get(targetPath);
    if (!mod) return true;
    if (mod.isCommonJs || mod.named.has(exportName)) return true;

    for (const reExportSpec of mod.reExportsAll) {
        if (!reExportSpec.startsWith("./") && !reExportSpec.startsWith("../")) {
            return true;
        }
        const resolved = resolveRelativeWorkspaceImport(targetPath, reExportSpec, workspaceKeys);
        if (resolved && hasResolvedNamedExport(resolved, exportName, moduleMap, workspaceKeys, visited)) {
            return true;
        }
    }

    return false;
}

/**
 * Validates syntax, structural completeness, and cross-file relative imports/exports
 * across workspace files using a single Babel AST pass per JS/TS file.
 */
export function validateProjectSyntax(
    files: Record<string, { code: string }>
): FileSyntaxError[] {
    const errors: FileSyntaxError[] = [];
    const workspaceKeys = new Set(Object.keys(files || {}));
    const moduleMap = new Map<string, ParsedModuleInfo>();

    for (const [path, fileObj] of Object.entries(files || {})) {
        const code = fileObj?.code;
        if (typeof code !== "string") continue;
        const lower = path.toLowerCase();

        if (lower.endsWith(".json")) {
            try {
                JSON.parse(code);
            } catch (err: unknown) {
                errors.push({
                    path,
                    message: err instanceof Error ? err.message : "Invalid JSON syntax",
                });
            }
            continue;
        }

        if (
            lower.endsWith(".js") ||
            lower.endsWith(".jsx") ||
            lower.endsWith(".mjs") ||
            lower.endsWith(".cjs") ||
            lower.endsWith(".ts") ||
            lower.endsWith(".tsx")
        ) {
            const isRootApp =
                lower === "/src/app.jsx" ||
                lower === "/app.jsx" ||
                lower === "/src/app.tsx" ||
                lower === "/app.tsx";

            if (isRootApp && !code.trim()) {
                errors.push({ path, message: "Empty application entry file" });
                continue;
            }

            let parsedAst: ReturnType<typeof babelParser.parse>;
            try {
                const plugins: babelParser.ParserPlugin[] = lower.endsWith(".tsx")
                    ? ["typescript", "jsx"]
                    : lower.endsWith(".ts")
                    ? ["typescript"]
                    : ["jsx"];
                parsedAst = babelParser.parse(code, { sourceType: "unambiguous", plugins });
            } catch (err: unknown) {
                const bErr = err as { message?: string; loc?: { line?: number; column?: number } };
                errors.push({
                    path,
                    message: bErr?.message || "Syntax error",
                    line: bErr?.loc?.line,
                    column: bErr?.loc?.column,
                });
                continue;
            }

            if (isRootApp) {
                const rootIssue = checkRootAppCompleteness(parsedAst, path, code);
                if (rootIssue) {
                    errors.push(rootIssue);
                    continue;
                }
            }

            // Catch truncated HTML template literals embedded inside JS helpers (e.g., buildPreviewDocument)
            if ((/<!DOCTYPE\s+html/i.test(code) || /<html[\s>]/i.test(code)) && !/<\/html>/i.test(code)) {
                errors.push({
                    path,
                    message: "Incomplete HTML document string detected (missing closing </html>)",
                });
            }

            moduleMap.set(path, extractModuleInfo(parsedAst, code));
        }
    }

    // Cross-file relative import & export verification for multi-file workspaces
    if (workspaceKeys.size > 1) {
        const reported = new Set<string>();
        for (const [sourcePath, info] of moduleMap.entries()) {
            for (const imp of info.imports) {
                if (
                    !imp.specifier.startsWith("./") &&
                    !imp.specifier.startsWith("../") &&
                    !imp.specifier.startsWith("@/")
                ) {
                    continue;
                }
                if (IGNORED_ASSET_EXTENSION_RE.test(imp.specifier)) {
                    continue;
                }

                const resolvedTarget = resolveRelativeWorkspaceImport(
                    sourcePath,
                    imp.specifier,
                    workspaceKeys
                );

                if (!resolvedTarget) {
                    const key = `${sourcePath}|missing|${imp.specifier}`;
                    if (!reported.has(key)) {
                        reported.add(key);
                        errors.push({
                            path: sourcePath,
                            message: `Unresolved relative import "${imp.specifier}" (target file does not exist in workspace)`,
                            line: imp.line,
                            column: imp.column,
                        });
                    }
                    continue;
                }

                const targetMod = moduleMap.get(resolvedTarget);
                if (!targetMod || targetMod.isCommonJs) {
                    continue;
                }

                if (imp.kind === "default" && !targetMod.hasDefault) {
                    const key = `${sourcePath}|default|${resolvedTarget}`;
                    if (!reported.has(key)) {
                        reported.add(key);
                        errors.push({
                            path: sourcePath,
                            message: `Missing default export in "${resolvedTarget}" (imported by "${sourcePath}")`,
                            line: imp.line,
                            column: imp.column,
                        });
                    }
                } else if (imp.kind === "named" && imp.importedName) {
                    if (!hasResolvedNamedExport(resolvedTarget, imp.importedName, moduleMap, workspaceKeys)) {
                        const key = `${sourcePath}|named|${resolvedTarget}|${imp.importedName}`;
                        if (!reported.has(key)) {
                            reported.add(key);
                            errors.push({
                                path: sourcePath,
                                message: `"${resolvedTarget}" does not export "${imp.importedName}" (imported by "${sourcePath}")`,
                                line: imp.line,
                                column: imp.column,
                            });
                        }
                    }
                }
            }
        }
    }

    return errors;
}

export const EMERGENCY_APP_STUB_MARKER = "zephyre-emergency-fallback-stub";

/**
 * Returns true if the supplied `/src/App.jsx` source is empty or matches
 * our emergency black-screen fallback stub rather than a generated application UI.
 */
export function isEmergencyFallbackAppStub(code?: string | null): boolean {
    if (typeof code !== "string" || !code.trim()) return true;
    if (code.includes(EMERGENCY_APP_STUB_MARKER)) return true;
    const trimmed = code.trim();
    return (
        trimmed.includes("min-h-screen bg-black text-white flex items-center justify-center") &&
        trimmed.split("\n").length <= 14 &&
        /<h1[^>]*>[^<]+<\/h1>/.test(trimmed) &&
        !/useState|useEffect|onClick|<button|<main|<section|<nav/.test(trimmed)
    );
}

export interface PartialRecoveryCheckOptions {
    /** The model ended its answer normally (nothing was cut off). */
    isFinishedAnswer?: boolean;
    hasExistingWorkspaceFiles?: boolean;
    isFixRequest?: boolean;
    isPythonIntent?: boolean;
}

/**
 * Determines whether a partially streamed LLM response contains enough structural code
 * to recover directly rather than failing over to another Gemini model.
 * Prevents half-streamed CSS/utility/data fragments from halting failover when `/src/App.jsx`
 * or imported components were never generated.
 */
export function canAcceptPartialLlmFiles(
    candidateFiles: Record<string, FileChange | { code: string }> | undefined | null,
    options: PartialRecoveryCheckOptions = {}
): boolean {
    if (!candidateFiles || typeof candidateFiles !== "object") return false;
    const normalizedChanges = normalizeFileChanges(candidateFiles);
    const entries = Object.entries(normalizedChanges);
    if (entries.length === 0) return false;

    if (options.hasExistingWorkspaceFiles || options.isFixRequest) {
        return entries.some(
            ([, change]) =>
                (typeof change.code === "string" && change.code.trim().length > 0) ||
                (Array.isArray(change.patches) && change.patches.length > 0)
        );
    }

    if (options.isPythonIntent) {
        return Boolean(
            normalizedChanges["/main.py"]?.code?.trim() ||
                normalizedChanges["/app.py"]?.code?.trim()
        );
    }

    const appCode = normalizedChanges["/src/App.jsx"]?.code;
    if (
        typeof appCode !== "string" ||
        appCode.trim().length < 80 ||
        isEmergencyFallbackAppStub(appCode)
    ) {
        return false;
    }

    const codeOnlyFiles: Record<string, { code: string }> = {};
    for (const [path, change] of entries) {
        if (typeof change.code === "string") {
            codeOnlyFiles[path] = { code: change.code };
        }
    }

    const withKit = ensureStarterKitFiles(codeOnlyFiles, { isNewApp: true }).files;
    const scaffolded = ensureStandardFiles(withKit, {}, "App");
    const syntaxErrors = validateProjectSyntax(scaffolded.files);

    const isImportProblem = (message: string) =>
        message.startsWith("Unresolved relative import ") || message.includes("does not export");
    // Registry components are added after generation, so importing one is not a missing file.
    const isAddedLater = (message: string) => {
        const specifier = /^Unresolved relative import "([^"]+)"/.exec(message)?.[1];
        return Boolean(specifier && findRegistryComponentByImportPath(specifier));
    };

    return !syntaxErrors.some(
        (err) =>
            !isAddedLater(err.message) &&
            // The repair step fixes a wrong import in seconds. Rejecting a finished app for one
            // would throw it away and start again on the next model.
            !(options.isFinishedAnswer && isImportProblem(err.message)) &&
            (err.path === "/src/App.jsx" ||
            err.message.startsWith("Unresolved relative import ") ||
            err.message.includes("Empty application entry") ||
            err.message.includes("no return statement"))
    );
}

/**
 * Stateful single-pass incremental JSON extractor for streaming Gemini output.
 * Emits newly completed `"<path>": { "code": "..." }` entries immediately as chunks arrive,
 * resetting safely if failover restarts the accumulated text stream.
 */
export function createStreamingJsonFileExtractor(): {
    push: (accumulatedText: string) => StreamedFileChange[];
    reset: () => void;
} {
    let lastLength = 0;
    let lastPrefix = "";
    let filesObjContentStart = -1;
    let committedPos = -1;
    let finishedFilesObj = false;
    const emittedByPath = new Map<string, string>();

    const skipWs = (text: string, idx: number): number => {
        while (idx < text.length && /\s/.test(text[idx])) idx++;
        return idx;
    };

    const readJsonString = (text: string, quoteIdx: number): { endQuote: number; rawSlice: string } | null => {
        if (quoteIdx >= text.length || text[quoteIdx] !== '"') return null;
        let i = quoteIdx + 1;
        while (i < text.length) {
            const ch = text[i];
            if (ch === "\\") {
                if (i + 1 >= text.length) return null;
                i += 2;
                continue;
            }
            if (ch === '"') {
                return { endQuote: i, rawSlice: text.slice(quoteIdx + 1, i) };
            }
            i++;
        }
        return null;
    };

    const skipJsonValue = (text: string, startIdx: number): number => {
        const i = skipWs(text, startIdx);
        if (i >= text.length) return -1;
        const first = text[i];
        if (first === '"') {
            const str = readJsonString(text, i);
            return str ? str.endQuote + 1 : -1;
        }
        if (first === "{" || first === "[") {
            let depth = 0;
            let cursor = i;
            while (cursor < text.length) {
                const ch = text[cursor];
                if (ch === '"') {
                    const str = readJsonString(text, cursor);
                    if (!str) return -1;
                    cursor = str.endQuote + 1;
                    continue;
                }
                if (ch === "{" || ch === "[") depth++;
                else if (ch === "}" || ch === "]") {
                    depth--;
                    if (depth === 0) return cursor + 1;
                }
                cursor++;
            }
            return -1;
        }
        let cursor = i;
        while (cursor < text.length && !/[,}\]\s]/.test(text[cursor])) cursor++;
        return cursor < text.length ? cursor : -1;
    };

    const locateFilesObjectStart = (text: string): number => {
        const rootBrace = text.indexOf("{");
        if (rootBrace === -1) return -1;
        let pos = rootBrace + 1;
        while (pos < text.length) {
            pos = skipWs(text, pos);
            if (pos >= text.length) return -1;
            if (text[pos] === ",") {
                pos++;
                continue;
            }
            if (text[pos] === "}") return -1;
            if (text[pos] !== '"') {
                pos++;
                continue;
            }
            const keyStr = readJsonString(text, pos);
            if (!keyStr) return -1;
            let keyName: string;
            try {
                keyName = JSON.parse(`"${keyStr.rawSlice}"`);
            } catch {
                keyName = decodeLooseJsonString(keyStr.rawSlice);
            }
            pos = skipWs(text, keyStr.endQuote + 1);
            if (pos >= text.length || text[pos] !== ":") return -1;
            pos = skipWs(text, pos + 1);
            if (pos >= text.length) return -1;
            if (keyName === "files" && text[pos] === "{") {
                return pos + 1;
            }
            const nextPos = skipJsonValue(text, pos);
            if (nextPos === -1) return -1;
            pos = nextPos;
        }
        return -1;
    };

    const reset = () => {
        lastLength = 0;
        lastPrefix = "";
        filesObjContentStart = -1;
        committedPos = -1;
        finishedFilesObj = false;
    };

    const push = (accumulatedText: string): StreamedFileChange[] => {
        if (!accumulatedText) return [];

        const prefixCheckLen = Math.min(lastLength, 128);
        if (
            accumulatedText.length < lastLength ||
            (prefixCheckLen > 0 && !accumulatedText.startsWith(lastPrefix))
        ) {
            reset();
        }
        lastLength = accumulatedText.length;
        lastPrefix = accumulatedText.slice(0, 128);

        if (finishedFilesObj) return [];

        if (filesObjContentStart === -1) {
            filesObjContentStart = locateFilesObjectStart(accumulatedText);
            if (filesObjContentStart === -1) return [];
            committedPos = filesObjContentStart;
        }

        const completed: StreamedFileChange[] = [];
        let pos = committedPos;

        while (pos < accumulatedText.length) {
            pos = skipWs(accumulatedText, pos);
            if (pos >= accumulatedText.length) break;
            if (accumulatedText[pos] === ",") {
                pos++;
                pos = skipWs(accumulatedText, pos);
            }
            if (pos >= accumulatedText.length) break;
            if (accumulatedText[pos] === "}") {
                finishedFilesObj = true;
                committedPos = pos + 1;
                break;
            }
            if (accumulatedText[pos] !== '"') break;

            const pathStr = readJsonString(accumulatedText, pos);
            if (!pathStr) break;

            let rawPath: string;
            try {
                rawPath = JSON.parse(`"${pathStr.rawSlice}"`);
            } catch {
                rawPath = decodeLooseJsonString(pathStr.rawSlice);
            }

            let inner = skipWs(accumulatedText, pathStr.endQuote + 1);
            if (inner >= accumulatedText.length || accumulatedText[inner] !== ":") break;
            inner = skipWs(accumulatedText, inner + 1);
            if (inner >= accumulatedText.length) break;

            if (accumulatedText[inner] !== "{") {
                const afterVal = skipJsonValue(accumulatedText, inner);
                if (afterVal === -1) break;
                committedPos = afterVal;
                pos = afterVal;
                continue;
            }

            let objCursor = inner + 1;
            let decodedCode: string | null = null;
            let entryClosed = false;

            while (objCursor < accumulatedText.length) {
                objCursor = skipWs(accumulatedText, objCursor);
                if (objCursor >= accumulatedText.length) break;
                if (accumulatedText[objCursor] === ",") {
                    objCursor++;
                    objCursor = skipWs(accumulatedText, objCursor);
                }
                if (objCursor >= accumulatedText.length) break;
                if (accumulatedText[objCursor] === "}") {
                    objCursor++;
                    entryClosed = true;
                    break;
                }
                if (accumulatedText[objCursor] !== '"') break;

                const propKey = readJsonString(accumulatedText, objCursor);
                if (!propKey) break;

                let propName: string;
                try {
                    propName = JSON.parse(`"${propKey.rawSlice}"`);
                } catch {
                    propName = propKey.rawSlice;
                }

                let valPos = skipWs(accumulatedText, propKey.endQuote + 1);
                if (valPos >= accumulatedText.length || accumulatedText[valPos] !== ":") break;
                valPos = skipWs(accumulatedText, valPos + 1);
                if (valPos >= accumulatedText.length) break;

                if (propName === "code" && accumulatedText[valPos] === '"') {
                    const codeStr = readJsonString(accumulatedText, valPos);
                    if (!codeStr) break;
                    try {
                        decodedCode = JSON.parse(`"${codeStr.rawSlice}"`);
                    } catch {
                        decodedCode = decodeLooseJsonString(codeStr.rawSlice);
                    }
                    objCursor = codeStr.endQuote + 1;
                } else {
                    const nextVal = skipJsonValue(accumulatedText, valPos);
                    if (nextVal === -1) break;
                    objCursor = nextVal;
                }
            }

            if (!entryClosed) break;

            committedPos = objCursor;
            pos = objCursor;

            if (decodedCode !== null) {
                const cleanPath = canonicalizeWorkspacePath(rawPath);
                const finalCode = normalizeGeneratedFileCode(cleanPath, decodedCode);
                if (emittedByPath.get(cleanPath) !== finalCode) {
                    emittedByPath.set(cleanPath, finalCode);
                    completed.push({ path: cleanPath, code: finalCode });
                }
            }
        }

        return completed;
    };

    return { push, reset };
}

/**
 * Normalizes a potentially loose JSON string body (which may contain unescaped double-quotes
 * or literal newlines/tabs from LLM code generation) into valid JSON-escaped text and decodes it.
 */
function decodeLooseJsonString(rawContent: string): string {
    let sanitized = "";
    const len = rawContent.length;

    for (let i = 0; i < len; i++) {
        const ch = rawContent[i];

        if (ch === "\\") {
            if (i + 1 >= len) {
                // Dangling backslash right at stream truncation
                break;
            }
            const next = rawContent[i + 1];
            if (next === '"' || next === "\\" || next === "/" || next === "b" || next === "f" || next === "n" || next === "r" || next === "t") {
                sanitized += "\\" + next;
                i++;
                continue;
            }
            if (next === "u" && i + 5 < len && /^[0-9a-fA-F]{4}$/.test(rawContent.slice(i + 2, i + 6))) {
                sanitized += rawContent.slice(i, i + 6);
                i += 5;
                continue;
            }
            // Non-JSON escape (e.g., \s, \d, \$, \'): preserve literal backslash + char
            sanitized += "\\\\" + next;
            i++;
            continue;
        }

        if (ch === '"') {
            sanitized += '\\"';
        } else if (ch === "\n") {
            sanitized += "\\n";
        } else if (ch === "\r") {
            sanitized += "\\r";
        } else if (ch === "\t") {
            sanitized += "\\t";
        } else if (ch.charCodeAt(0) < 0x20) {
            // Strip other ASCII control chars
        } else {
            sanitized += ch;
        }
    }

    try {
        return JSON.parse(`"${sanitized}"`);
    } catch {
        return rawContent
            .replace(/\\n/g, "\n")
            .replace(/\\r/g, "\r")
            .replace(/\\t/g, "\t")
            .replace(/\\"/g, '"')
            .replace(/\\\\/g, "\\");
    }
}

/**
 * Extracts a top-level metadata string field ("assistantMessage" or "title") structurally,
 * surviving internal unescaped double quotes.
 */
function extractTopLevelStringField(raw: string, fieldName: string, fallback: string): string {
    const startMatch = new RegExp(`(?:^|[^\\\\])"${fieldName}"\\s*:\\s*"`).exec(raw);
    if (!startMatch) return fallback;

    const valueStart = startMatch.index + startMatch[0].length;
    const after = raw.slice(valueStart);
    const endMatch = after.match(/"\s*(?:,\s*"(?:assistantMessage|title|files|dependencies)"\s*:|\s*\})/);
    if (endMatch && endMatch.index !== undefined) {
        return decodeLooseJsonString(after.slice(0, endMatch.index));
    }

    const basicMatch = after.match(/^((?:[^"\\]|\\.)*)"/);
    return basicMatch ? decodeLooseJsonString(basicMatch[1]) : fallback;
}

/**
 * Extracts patches array entries even if individual search/replace strings had unescaped quotes.
 */
function extractPatchesFromSegment(segment: string): FilePatch[] {
    const trimmed = segment.replace(/\s*\}\s*,?(?:\s*\}\s*,?)?\s*$/, "").trim();
    const arrayCandidate = `[${trimmed.endsWith("]") ? trimmed : trimmed + "]"}`;
    try {
        const direct = JSON.parse(arrayCandidate);
        if (Array.isArray(direct)) {
            return direct.filter((p) => p && typeof p.search === "string" && typeof p.replace === "string");
        }
    } catch {}
    try {
        const rep = JSON.parse(jsonrepair(arrayCandidate));
        if (Array.isArray(rep)) {
            return rep.filter((p) => p && typeof p.search === "string" && typeof p.replace === "string");
        }
    } catch {}

    const patches: FilePatch[] = [];
    const patchHeaderRegex = /(?:^|[^\\])"search"\s*:\s*"/g;
    const starts: { searchContentStart: number; matchStart: number }[] = [];
    let m: RegExpExecArray | null;
    while ((m = patchHeaderRegex.exec(trimmed)) !== null) {
        const matchStart = m[0].startsWith('"') ? m.index : m.index + 1;
        starts.push({ searchContentStart: m.index + m[0].length, matchStart });
    }

    for (let i = 0; i < starts.length; i++) {
        const endBound = i + 1 < starts.length ? starts[i + 1].matchStart : trimmed.length;
        const block = trimmed.slice(starts[i].searchContentStart, endBound);
        const midMatch = block.match(/"\s*,\s*"replace"\s*:\s*"/);
        if (!midMatch || midMatch.index === undefined) continue;
        const rawSearch = block.slice(0, midMatch.index);
        let rawReplace = block.slice(midMatch.index + midMatch[0].length);
        const endPatchMatch = rawReplace.match(/"\s*\}\s*(?:,\s*)?(?:\]\s*)?$/);
        if (!endPatchMatch || endPatchMatch.index === undefined) continue;
        rawReplace = rawReplace.slice(0, endPatchMatch.index);
        patches.push({
            search: decodeLooseJsonString(rawSearch),
            replace: decodeLooseJsonString(rawReplace),
        });
    }
    return patches;
}

/**
 * Structural boundary extractor for malformed or truncated LLM responses.
 * Unlike simple character regexes, slices strictly between sibling JSON property headers
 * so an unescaped double-quote inside JS strings/templates never truncates a file prematurely.
 */
function extractPartialLlmResponse(raw: string): ParsedLlmResponse | null {
    try {
        const files: Record<string, FileChange> = {};

        const assistantMessage = extractTopLevelStringField(raw, "assistantMessage", "Generated application files.");
        const title = extractTopLevelStringField(raw, "title", "Zephyre App");

        // Locate every file property entry header: "<path>": { "code": " OR "<path>": { "patches": [
        const fileHeaderRegex = /(?:^|[^\\])"((?:\/[^"\n\\]+|[a-zA-Z0-9_.\-\/]+\.[a-zA-Z0-9]{1,8}))"\s*:\s*\{\s*"(code|patches)"\s*:\s*("|\[)/g;
        interface HeaderEntry {
            path: string;
            kind: "code" | "patches";
            matchStart: number;
            contentStart: number;
        }
        const headers: HeaderEntry[] = [];
        let hMatch: RegExpExecArray | null;
        while ((hMatch = fileHeaderRegex.exec(raw)) !== null) {
            const matchStart = hMatch[0].startsWith('"') ? hMatch.index : hMatch.index + 1;
            headers.push({
                path: hMatch[1],
                kind: hMatch[2] as "code" | "patches",
                matchStart,
                contentStart: hMatch.index + hMatch[0].length,
            });
        }

        if (headers.length === 0) return null;

        // Locate sibling top-level "dependencies": { right after closing "files" object (after first file header)
        let depsKeyIdx = -1;
        let depsBraceStart = -1;
        const depsBoundaryRegex = /\}\s*\}\s*,\s*"dependencies"\s*:\s*\{/g;
        depsBoundaryRegex.lastIndex = headers[0].contentStart;
        const depsMatch = depsBoundaryRegex.exec(raw);
        if (depsMatch) {
            const relDepsOffset = depsMatch[0].indexOf('"dependencies"');
            depsKeyIdx = depsMatch.index + relDepsOffset;
            depsBraceStart = depsMatch.index + depsMatch[0].length - 1;
        }

        for (let i = 0; i < headers.length; i++) {
            const hdr = headers[i];
            const nextBound =
                i + 1 < headers.length
                    ? headers[i + 1].matchStart
                    : depsKeyIdx !== -1 && depsKeyIdx > hdr.contentStart
                    ? depsKeyIdx
                    : raw.length;

            const segment = raw.slice(hdr.contentStart, nextBound);

            if (hdr.kind === "code") {
                let rawCode = segment;
                if (i < headers.length - 1) {
                    const tailMatch = segment.match(/"\s*\}\s*,\s*$/);
                    if (tailMatch && tailMatch.index !== undefined) {
                        rawCode = segment.slice(0, tailMatch.index);
                    }
                } else if (depsKeyIdx !== -1 && depsKeyIdx > hdr.contentStart) {
                    const tailMatch = segment.match(/"\s*\}\s*(?:,\s*)?\}\s*,\s*$/) || segment.match(/"\s*\}\s*,?\s*$/);
                    if (tailMatch && tailMatch.index !== undefined) {
                        rawCode = segment.slice(0, tailMatch.index);
                    }
                } else {
                    const tailMatch =
                        segment.match(/"\s*\}\s*(?:,?\s*\}\s*){1,2}$/) ||
                        segment.match(/"\s*\}\s*,?\s*$/) ||
                        segment.match(/"\s*$/);
                    if (tailMatch && tailMatch.index !== undefined) {
                        rawCode = segment.slice(0, tailMatch.index);
                    }
                }

                files[hdr.path] = { code: decodeLooseJsonString(rawCode) };
            } else {
                const patches = extractPatchesFromSegment(segment);
                if (patches.length > 0) {
                    files[hdr.path] = { patches };
                }
            }
        }

        // Recover dependencies block if present
        let dependencies: Record<string, string> = {};
        if (depsBraceStart !== -1) {
            const depsTail = raw.slice(depsBraceStart);
            const endDeps = depsTail.indexOf("}");
            const depsObjStr = endDeps !== -1 ? depsTail.slice(0, endDeps + 1) : depsTail + "}";
            try {
                const parsedDeps = JSON.parse(depsObjStr);
                if (parsedDeps && typeof parsedDeps === "object") dependencies = parsedDeps;
            } catch {
                try {
                    const repDeps = JSON.parse(jsonrepair(depsObjStr));
                    if (repDeps && typeof repDeps === "object") dependencies = repDeps;
                } catch {}
            }
        }

        if (Object.keys(files).length > 0) {
            return {
                assistantMessage,
                title,
                files: normalizeFileChanges(files),
                dependencies,
            };
        }
    } catch {
        // Fallback extraction failed
    }
    return null;
}

/**
 * Scores a recovered ParsedLlmResponse by recovered file count and Babel AST validity
 * so clipped jsonrepair attempts never preempt a fuller structural extraction.
 */
function scoreParsedResponse(parsed: ParsedLlmResponse | null): number {
    if (!parsed?.files) return 0;
    const entries = Object.entries(parsed.files);
    if (entries.length === 0) return 0;

    let score = entries.length * 100;
    for (const [fPath, fileObj] of entries) {
        const code = fileObj?.code;
        if (typeof code !== "string" || !code.trim()) continue;
        const lower = fPath.toLowerCase();
        if (
            lower.endsWith(".js") ||
            lower.endsWith(".jsx") ||
            lower.endsWith(".ts") ||
            lower.endsWith(".tsx")
        ) {
            if (isJsSyntaxValid(code, fPath)) score += 60;
            if (fPath === "/src/App.jsx") score += 40;
        } else {
            score += 20;
        }
        score += Math.min(20, Math.floor(code.length / 250));
    }
    return score;
}

function tryJsonRepairParse(input: string): ParsedLlmResponse | null {
    try {
        const repaired = jsonrepair(input);
        const parsed = JSON.parse(repaired);
        if (parsed && typeof parsed === "object" && parsed.files) {
            return {
                ...parsed,
                files: normalizeFileChanges(parsed.files),
            };
        }
    } catch {
        // Fallback to alternative recovery strategy
    }
    return null;
}

/**
 * Robust LLM JSON Parser that guarantees valid output across all token-length and streaming edge cases.
 */
export function parseLlmJson(raw: string): ParsedLlmResponse {
    let clean = raw.trim();

    // Strip markdown code fences
    if (clean.startsWith("```json")) clean = clean.slice(7);
    else if (clean.startsWith("```")) clean = clean.slice(3);
    if (clean.endsWith("```")) clean = clean.slice(0, -3);
    clean = clean.trim();

    // Locate outer JSON boundary
    const firstBrace = clean.indexOf("{");
    const lastBrace = clean.lastIndexOf("}");
    let candidate = clean;
    if (firstBrace !== -1 && lastBrace !== -1 && lastBrace > firstBrace) {
        candidate = clean.substring(firstBrace, lastBrace + 1);
    } else if (firstBrace !== -1) {
        candidate = clean.substring(firstBrace);
    }

    // Attempt 1: Standard JSON.parse on candidate
    try {
        const parsed = JSON.parse(candidate);
        if (parsed && typeof parsed === "object" && parsed.files) {
            return {
                ...parsed,
                files: normalizeFileChanges(parsed.files),
            };
        }
    } catch {}

    // When strict JSON fails, compare jsonrepair attempts against structural boundary
    // extraction and choose whichever recovers more complete, AST-valid files.
    const sanitized = candidate.replace(/[\u0000-\u0008\u000B\u000C\u000E-\u001F]+/g, "");
    const rawSanitized = clean.replace(/[\u0000-\u0008\u000B\u000C\u000E-\u001F]+/g, "");

    const repairCandidates = [
        candidate,
        sanitized,
        sanitized + '"}',
        sanitized + '"} }',
        sanitized + '"}} }',
        sanitized + '}}',
        sanitized + '}}}',
        sanitized + '"\n}\n}',
        sanitized + '"\n}\n}\n}',
    ];

    let bestRepair: ParsedLlmResponse | null = null;
    for (const attempt of repairCandidates) {
        const res = tryJsonRepairParse(attempt);
        if (res && (!bestRepair || scoreParsedResponse(res) > scoreParsedResponse(bestRepair))) {
            bestRepair = res;
        }
    }

    const partial = extractPartialLlmResponse(rawSanitized);

    if (bestRepair && partial) {
        // Give jsonrepair a slight tie-breaker (+5) since it preserves dependencies/metadata
        return scoreParsedResponse(bestRepair) + 5 >= scoreParsedResponse(partial)
            ? bestRepair
            : partial;
    }
    if (bestRepair) return bestRepair;
    if (partial) return partial;

    // Final attempt: jsonrepair on full sanitized raw string
    const finalRepaired = jsonrepair(rawSanitized);
    const finalParsed = JSON.parse(finalRepaired);
    return {
        ...finalParsed,
        files: normalizeFileChanges(finalParsed.files || {}),
    };
}

/**
 * Automatically repairs common LLM truncation artifacts using a LIFO delimiter stack,
 * comment & template-expression tracking, and JSX tag awareness.
 * Leaves already syntactically valid JS/JSX/TS files untouched.
 */
export function repairTruncatedCode(code: string, filePath = "/file.jsx"): string {
    if (!code || typeof code !== "string") return code;

    // Never mutate files that already parse cleanly with Babel AST
    if (isJsSyntaxValid(code, filePath)) {
        return code;
    }

    let cleaned = code.trimEnd();

    // Strip dangling incomplete attribute assignment (e.g. `size=` or `className=`)
    cleaned = cleaned.replace(/\s+[A-Za-z_:$][\w.\-:$]*=\s*$/, "");
    // Strip dangling `<` or `</`
    cleaned = cleaned.replace(/<\/?\s*$/, "");
    // Strip trailing incomplete object properties (including uncolonized keys in truncated array objects like `sources: [{ id`)
    cleaned = cleaned.replace(/,\s*[A-Za-z_$][\w$]*\s*:\s*$/, "");
    cleaned = cleaned.replace(/(\{\s*)[A-Za-z_$][\w$]*\s*:\s*$/, "$1");
    cleaned = cleaned.replace(/(\[\s*)\{\s*[A-Za-z_$][\w$]*\s*:?\s*$/, "$1");
    cleaned = cleaned.replace(/(},\s*)\{\s*[A-Za-z_$][\w$]*\s*:?\s*$/, "}");
    cleaned = cleaned.replace(
        /(:\s*(?:['"`][^'"`]*['"`]|true|false|null|\d+(?:\.\d+)?|[\]\}]))\s*,\s*[A-Za-z_$][\w$]*\s*$/,
        "$1"
    );

    const delimStack: ("{" | "[" | "(" | "${")[] = [];
    const jsxElements: { tag: string; delimDepth: number }[] = [];
    let inString: "'" | '"' | "`" | null = null;
    let inLineComment = false;
    let inBlockComment = false;
    let inJsxOpenTag = false;
    let currentJsxTagName = "";
    let jsxTagExprDepth = 0;
    let jsxOpenTagDelimDepth = 0;

    for (let i = 0; i < cleaned.length; i++) {
        const ch = cleaned[i];
        const next = cleaned[i + 1] ?? "";

        if (inLineComment) {
            if (ch === "\n") inLineComment = false;
            continue;
        }
        if (inBlockComment) {
            if (ch === "*" && next === "/") {
                inBlockComment = false;
                i++;
            }
            continue;
        }

        if (inString) {
            if (ch === "\\") {
                i++;
                continue;
            }
            if (inString === "`" && ch === "$" && next === "{") {
                delimStack.push("${");
                inString = null;
                i++;
                continue;
            }
            if (ch === inString) {
                inString = null;
                continue;
            }
            // Single/double quoted strings in JS cannot cross raw newlines;
            // guards against JSX child apostrophes like <p>User's</p>.
            if ((inString === "'" || inString === '"') && ch === "\n") {
                inString = null;
            }
            continue;
        }

        // Comments (outside JSX tag body/text; in JS expression/global mode)
        if (ch === "/" && next === "/") {
            inLineComment = true;
            i++;
            continue;
        }
        if (ch === "/" && next === "*") {
            inBlockComment = true;
            i++;
            continue;
        }

        // Quotes: ignore contractions like `User's` / `Don't` inside JSX text
        if (ch === "'" || ch === '"' || ch === "`") {
            if (
                ch === "'" &&
                i > 0 &&
                /[A-Za-z]/.test(cleaned[i - 1]) &&
                /[A-Za-z]/.test(next)
            ) {
                continue;
            }
            inString = ch;
            continue;
        }

        // JSX tag detection outside strings/comments
        if (inJsxOpenTag) {
            if (ch === "{") {
                jsxTagExprDepth++;
                delimStack.push("{");
                continue;
            }
            if (ch === "}") {
                if (jsxTagExprDepth > 0) jsxTagExprDepth--;
                const popped = delimStack.pop();
                if (popped === "${") inString = "`";
                continue;
            }
            if (jsxTagExprDepth === 0) {
                if (ch === "/" && next === ">") {
                    inJsxOpenTag = false;
                    currentJsxTagName = "";
                    i++;
                    continue;
                }
                if (ch === ">") {
                    if (currentJsxTagName) {
                        jsxElements.push({ tag: currentJsxTagName, delimDepth: delimStack.length });
                    }
                    inJsxOpenTag = false;
                    currentJsxTagName = "";
                    continue;
                }
            }
            if (ch === "(") delimStack.push("(");
            else if (ch === ")") {
                const idx = delimStack.lastIndexOf("(");
                if (idx !== -1) delimStack.splice(idx, 1);
            } else if (ch === "[") delimStack.push("[");
            else if (ch === "]") {
                const idx = delimStack.lastIndexOf("[");
                if (idx !== -1) delimStack.splice(idx, 1);
            }
            continue;
        }

        // Closing JSX element `</Tag>`
        if (ch === "<" && next === "/") {
            const closeMatch = cleaned.slice(i).match(/^<\/\s*([A-Za-z_$][\w.$]*)\s*>/);
            if (closeMatch) {
                const tag = closeMatch[1];
                const idx = jsxElements.map((e) => e.tag).lastIndexOf(tag);
                if (idx !== -1) jsxElements.splice(idx, 1);
                i += closeMatch[0].length - 1;
                continue;
            }
            if (cleaned.slice(i).startsWith("</>")) {
                const idx = jsxElements.map((e) => e.tag).lastIndexOf("");
                if (idx !== -1) jsxElements.splice(idx, 1);
                i += 2;
                continue;
            }
        }

        // Opening JSX element `<Tag` when preceded by non-identifier/expression start
        if (ch === "<") {
            const prevSlice = cleaned.slice(0, i).trimEnd();
            const prevChar = prevSlice[prevSlice.length - 1] ?? "";
            const isExprStart =
                prevSlice.length === 0 ||
                "=(,[{:?;!&|>+-*%".includes(prevChar) ||
                /\b(?:return|yield|await|throw|case|else)\s*$/.test(prevSlice);

            const openMatch = cleaned.slice(i).match(/^<([A-Za-z_$][\w.$]*)(?=[\s/>]|$)/);
            if (isExprStart && openMatch) {
                inJsxOpenTag = true;
                currentJsxTagName = openMatch[1];
                jsxTagExprDepth = 0;
                jsxOpenTagDelimDepth = delimStack.length;
                i += openMatch[0].length - 1;
                continue;
            }
            if (isExprStart && cleaned.slice(i, i + 2) === "<>") {
                jsxElements.push({ tag: "", delimDepth: delimStack.length });
                i += 1;
                continue;
            }
        }

        // Standard delimiters
        if (ch === "{" || ch === "[" || ch === "(") {
            delimStack.push(ch);
        } else if (ch === "}") {
            const top = delimStack[delimStack.length - 1];
            if (top === "${") {
                delimStack.pop();
                inString = "`";
            } else if (top === "{") {
                delimStack.pop();
            } else {
                const idx = delimStack.lastIndexOf("{");
                if (idx !== -1) delimStack.splice(idx, 1);
            }
        } else if (ch === "]") {
            if (delimStack[delimStack.length - 1] === "[") {
                delimStack.pop();
            } else {
                const idx = delimStack.lastIndexOf("[");
                if (idx !== -1) delimStack.splice(idx, 1);
            }
        } else if (ch === ")") {
            if (delimStack[delimStack.length - 1] === "(") {
                delimStack.pop();
            } else {
                const idx = delimStack.lastIndexOf("(");
                if (idx !== -1) delimStack.splice(idx, 1);
            }
        }
    }

    // 1. Close unclosed comment or string
    if (inBlockComment) {
        cleaned += " */";
    }
    if (inString) {
        cleaned += inString;
    }

    // Strip any dangling trailing object dot like `user.` right before closing
    cleaned = cleaned.replace(/([A-Za-z_$][\w$]*)\.\s*$/, "$1");

    const closeJsxAtOrAboveDepth = (depth: number) => {
        while (jsxElements.length > 0 && jsxElements[jsxElements.length - 1].delimDepth >= depth) {
            const el = jsxElements.pop()!;
            cleaned += el.tag ? `</${el.tag}>` : "</>";
        }
    };

    const popDelimToken = (top: "{" | "[" | "(" | "${") => {
        if (top === "${") {
            cleaned += "}`";
        } else if (top === "(") {
            if (/\breturn\s*\(\s*$/.test(cleaned)) {
                cleaned += "null";
            }
            cleaned += ")";
        } else if (top === "[") {
            const hasEnclosingDelimiter = delimStack.length > 0;
            cleaned += hasEnclosingDelimiter ? "\n]" : "\n];";
        } else if (top === "{") {
            cleaned += "\n}";
        }
    };

    // 2. If truncated inside an unclosed JSX opening tag (<div style={{ a: 1),
    // first unwind any open attribute expression braces down to jsxOpenTagDelimDepth, then close ` />`
    if (inJsxOpenTag) {
        while (delimStack.length > jsxOpenTagDelimDepth) {
            closeJsxAtOrAboveDepth(delimStack.length);
            popDelimToken(delimStack.pop()!);
        }
        cleaned += " />";
    }

    // 3. Unwind remaining JSX open elements & delimiter stack strictly in LIFO order
    while (delimStack.length > 0) {
        closeJsxAtOrAboveDepth(delimStack.length);
        popDelimToken(delimStack.pop()!);
    }
    closeJsxAtOrAboveDepth(0);

    return cleaned;
}

/**
 * Ensures complete, modular, production-grade project hierarchy:
 * - /src/App.jsx as canonical React entry component
 * - /src/lib/utils.js with cn() helper
 * - /README.md with architecture notes
 * - /index.html with error bridge
 * - /vite.config.js with allowedHosts, polling, and HMR
 * - /src/main.jsx mounting /src/App.jsx
 * - /package.json with React 19 and necessary dependencies
 * - Complete de-duplication of root /App.jsx
 */
export function ensureStandardFiles(
    files: Record<string, { code: string }>,
    dependencies: Record<string, string>,
    title: string
): { files: Record<string, { code: string }>; dependencies: Record<string, string> } {
    const updatedFiles = normalizeFilePaths(files);
    const isPython = Object.keys(updatedFiles).some((p) => p.endsWith(".py") || p.includes("requirements.txt"));

    if (isPython) {
        if (!updatedFiles["/requirements.txt"]) {
            updatedFiles["/requirements.txt"] = { code: "fastapi\nuvicorn\njinja2\n" };
        }
        return { files: updatedFiles, dependencies };
    }

    // Ensure root index.html with Error Bridge attached (bundled Tailwind v4 replaces Play CDN)
    if (!updatedFiles["/index.html"]) {
        updatedFiles["/index.html"] = {
            code: `<!DOCTYPE html>
<html lang="en">
  <head>
    <meta charset="UTF-8" />
    <meta name="viewport" content="width=device-width, initial-scale=1.0" />
    <title>${title || "Zephyre App"}</title>
    ${ZEPHYRE_ERROR_BRIDGE_SCRIPT}
  </head>
  <body>
    <div id="root"></div>
    <script type="module" src="/src/main.jsx"></script>
  </body>
</html>`,
        };
    } else {
        let code = stripTailwindCdnScript(updatedFiles["/index.html"].code);
        if (!code.includes('id="zephyre-error-bridge"')) {
            if (code.includes("</head>")) {
                code = code.replace("</head>", `${ZEPHYRE_ERROR_BRIDGE_SCRIPT}\n</head>`);
            } else {
                code = `${ZEPHYRE_ERROR_BRIDGE_SCRIPT}\n${code}`;
            }
        }
        updatedFiles["/index.html"] = { code };
    }

    // Ensure /src/index.css exists and uses Tailwind CSS v4 `@import "tailwindcss";`
    if (updatedFiles["/src/index.css"]) {
        updatedFiles["/src/index.css"] = {
            code: normalizeCssForTailwindV4(updatedFiles["/src/index.css"].code),
        };
    } else if (updatedFiles["/index.css"]) {
        updatedFiles["/index.css"] = {
            code: normalizeCssForTailwindV4(updatedFiles["/index.css"].code),
        };
    } else if (!updatedFiles["/src/App.css"] && !updatedFiles["/App.css"]) {
        updatedFiles["/src/index.css"] = { code: STANDARD_TAILWIND_CSS };
    }

    // Ensure root vite.config.js with allowedHosts: true, polling, @tailwindcss/vite, and HMR
    const viteKey = Object.keys(updatedFiles).find(
        (k) => k === "/vite.config.js" || k === "/vite.config.ts"
    );
    if (!viteKey || !isStandardCompatibleViteConfig(updatedFiles[viteKey].code)) {
        if (viteKey && viteKey !== "/vite.config.js") delete updatedFiles[viteKey];
        updatedFiles["/vite.config.js"] = {
            code: STANDARD_VITE_CONFIG,
        };
    }

    // Ensure /src/lib/utils.js exists for clean cn() helper
    if (!updatedFiles["/src/lib/utils.js"] && !updatedFiles["/src/lib/utils.ts"]) {
        updatedFiles["/src/lib/utils.js"] = {
            code: STANDARD_UTILS_CODE,
        };
    }

    // Ensure /README.md exists
    const hasServerJs = Boolean(updatedFiles["/server.js"]);
    if (!updatedFiles["/README.md"]) {
        updatedFiles["/README.md"] = {
            code: generateReadme(title, hasServerJs),
        };
    }

    // Ensure /src/main.jsx entry point exists and imports CSS cleanly
    const cssImportLine = updatedFiles["/src/index.css"]
        ? "import './index.css';\n"
        : updatedFiles["/index.css"]
        ? "import '../index.css';\n"
        : updatedFiles["/src/App.css"]
        ? "import './App.css';\n"
        : updatedFiles["/App.css"]
        ? "import '../App.css';\n"
        : "";
    if (!updatedFiles["/src/main.jsx"]) {
        updatedFiles["/src/main.jsx"] = {
            code: `import React, { StrictMode } from 'react';
import ReactDOM from 'react-dom/client';
import App from './App.jsx';
${cssImportLine}
// Live mount handshake for Zephyre IDE
if (typeof window !== 'undefined') {
  window.__zephyre_mounted = true;
  try {
    window.parent.postMessage({ source: 'zephyre-preview-mounted' }, '*');
    var initLoader = document.getElementById('zephyre-initial-loader');
    if (initLoader) initLoader.remove();
  } catch (e) {}
}

const rootElement = document.getElementById('root');
if (rootElement) {
  ReactDOM.createRoot(rootElement).render(
    <StrictMode>
      <App />
    </StrictMode>
  );
}`,
        };
    } else if (cssImportLine && !/['"][^'"]*\.css['"]/.test(updatedFiles["/src/main.jsx"].code)) {
        updatedFiles["/src/main.jsx"] = {
            code: `${cssImportLine}${updatedFiles["/src/main.jsx"].code}`,
        };
    }

    // Ensure canonical /src/App.jsx exists
    if (!updatedFiles["/src/App.jsx"]) {
        if (updatedFiles["/App.jsx"]) {
            updatedFiles["/src/App.jsx"] = updatedFiles["/App.jsx"];
            delete updatedFiles["/App.jsx"];
        } else {
            updatedFiles["/src/App.jsx"] = {
                code: `/* ${EMERGENCY_APP_STUB_MARKER} */
import React from 'react';

export default function App() {
  return (
    <div className="min-h-screen bg-black text-white flex items-center justify-center">
      <h1 className="text-2xl font-bold">${title || "Zephyre App"}</h1>
    </div>
  );
}`,
            };
        }
    } else {
        // Delete root /App.jsx so it never duplicates in file explorer
        delete updatedFiles["/App.jsx"];
    }

    // Ensure package.json exists and stays synchronized with newly added dependencies
    const hasScssFiles = Object.keys(updatedFiles).some(
        (p) => p.endsWith(".scss") || p.endsWith(".sass")
    );
    const pkgMerge = mergeStandardPackageJson(updatedFiles["/package.json"]?.code, {
        userDeps: dependencies,
        hasServerJs,
        hasScssFiles,
        preserveMalformed: true,
    });
    if (pkgMerge.changed && pkgMerge.jsonText !== undefined) {
        updatedFiles["/package.json"] = { code: pkgMerge.jsonText };
    }
    const syncedDeps: Record<string, string> = pkgMerge.dependencies;

    // 1. Repair truncated code in all JS/JSX files
    for (const [path, fileObj] of Object.entries(updatedFiles)) {
        if (path.endsWith(".js") || path.endsWith(".jsx") || path.endsWith(".ts") || path.endsWith(".tsx")) {
            const repaired = repairTruncatedCode(fileObj.code, path);
            if (repaired !== fileObj.code) {
                updatedFiles[path] = { code: repaired };
            }
        }
    }

    // 2. Cross-check named exports between local project files
    // If a component imports { X } from './data/mockData', ensure target file exports X
    const exportMap: Record<string, Set<string>> = {};
    const fileKeys = new Set(Object.keys(updatedFiles));
    for (const [path, fileObj] of Object.entries(updatedFiles)) {
        if (!path.endsWith(".js") && !path.endsWith(".jsx")) continue;
        const code = fileObj.code;
        const importRegex = /import\s{1,20}\{([^}]{1,3000})\}\s{1,20}from\s{1,20}['"](\.[^'"]+)['"]/g;
        let match: RegExpExecArray | null;
        while ((match = importRegex.exec(code)) !== null) {
            const importNames = match[1]
                .split(",")
                .map((s) => s.trim().split(/\s+as\s+/)[0].trim())
                .filter(Boolean);
            const targetKey = resolveRelativeWorkspaceImport(path, match[2], fileKeys);
            if (targetKey) {
                if (!exportMap[targetKey]) exportMap[targetKey] = new Set();
                for (const name of importNames) {
                    exportMap[targetKey].add(name);
                }
            }
        }
    }

    // Ensure all required named exports exist in target files
    for (const [targetPath, requiredExports] of Object.entries(exportMap)) {
        let code = updatedFiles[targetPath].code;
        let addedExports = false;
        for (const exp of requiredExports) {
            const hasExport =
                new RegExp(`\\bexport\\s+(?:const|let|var|function|class)\\s+${exp}\\b`).test(code) ||
                new RegExp(`\\bexport\\s*\\{[^}]*\\b${exp}\\b[^}]*\\}`).test(code);
            if (!hasExport) {
                if (
                    exp.toLowerCase().includes("category") ||
                    exp.toLowerCase().includes("categories") ||
                    exp.toLowerCase().includes("mood")
                ) {
                    code += `\nexport const ${exp} = ['All', 'Featured', 'Active', 'Recent'];\n`;
                } else {
                    code += `\nexport const ${exp} = [];\n`;
                }
                addedExports = true;
            }
        }
        if (addedExports) {
            updatedFiles[targetPath] = { code };
        }
    }

    return { files: updatedFiles, dependencies: syncedDeps };
}
