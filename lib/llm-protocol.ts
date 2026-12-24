/**
 * Zephyre tagged output protocol (v2).
 *
 * The model writes raw code inside XML-like tags instead of JSON strings. That
 * avoids escaping every quote and newline (fewer output tokens) and removes the
 * "invalid JSON" failure class. Grammar (each tag starts on its own line):
 *
 *   <title>Short app title</title>
 *   <deps>
 *   package-name@^1.2.3
 *   </deps>
 *   <file path="/src/App.jsx">
 *   ...raw file contents...
 *   </file>
 *   <edit path="/src/components/Header.jsx">
 *   <<<<<<< SEARCH
 *   exact existing lines
 *   =======
 *   replacement lines
 *   >>>>>>> REPLACE
 *   </edit>
 *   <delete path="/src/components/Old.jsx" />
 *   <summary>
 *   Two to four sentences for the user.
 *   </summary>
 */
import type { FileChange, FilePatch, ParsedLlmResponse } from "@/lib/ai-json-parser";

export const PROTOCOL_VERSION = "tags-v2";

export type ProtocolBlock =
    | { kind: "title"; value: string }
    | { kind: "deps"; deps: Record<string, string> }
    | { kind: "file"; path: string; code: string }
    | { kind: "edit"; path: string; patches: FilePatch[]; malformed: boolean }
    | { kind: "delete"; path: string }
    | { kind: "summary"; value: string };

export interface TaggedParseResult extends ParsedLlmResponse {
    deletes: string[];
    /** Path of a <file>/<edit> block that was opened but never closed (truncated output). */
    truncatedPath?: string;
    /** Edit blocks whose SEARCH/REPLACE markers could not be parsed. */
    malformedEdits: string[];
    complete: boolean;
}

const OPEN_TAG = /^[ \t]*<(title|deps|file|edit|delete|summary)\b([^>\n]*?)(\/?)>/gm;

function attr(attrs: string, name: string): string | null {
    const m = attrs.match(new RegExp(`${name}\\s*=\\s*"([^"]*)"`)) ?? attrs.match(new RegExp(`${name}\\s*=\\s*'([^']*)'`));
    return m ? m[1].trim() : null;
}

function normalizePath(raw: string): string {
    const trimmed = raw.trim().replace(/\\/g, "/");
    return trimmed.startsWith("/") ? trimmed : `/${trimmed}`;
}

/** Removes a ``` fence the model sometimes wraps around a file body. */
function stripCodeFence(body: string): string {
    const lines = body.split("\n");
    if (lines.length >= 2 && /^\s*```[\w.+-]*\s*$/.test(lines[0]) && /^\s*```\s*$/.test(lines[lines.length - 1])) {
        return lines.slice(1, -1).join("\n");
    }
    return body;
}

function bodyOf(raw: string): string {
    // Drop exactly one newline after the opening tag and before the closing tag.
    let body = raw.replace(/^\r?\n/, "").replace(/\r\n/g, "\n");
    body = body.replace(/\n[ \t]*$/, "");
    return stripCodeFence(body);
}

export function parseDepsBlock(body: string): Record<string, string> {
    const deps: Record<string, string> = {};
    for (const rawLine of body.split(/\r?\n|,/)) {
        const line = rawLine.trim().replace(/^[-*]\s*/, "");
        if (!line || line.startsWith("#")) continue;
        const at = line.lastIndexOf("@");
        const name = at > 0 ? line.slice(0, at).trim() : line;
        const version = at > 0 ? line.slice(at + 1).trim() : "latest";
        if (/^(@[a-z0-9][\w.-]*\/)?[a-z0-9][\w.-]*$/i.test(name)) {
            deps[name] = version || "latest";
        }
    }
    return deps;
}

const SEARCH_MARK = /^[ \t]*<{5,9}[ \t]*SEARCH[ \t]*$/;
const DIVIDER_MARK = /^[ \t]*={5,9}[ \t]*$/;
const REPLACE_MARK = /^[ \t]*>{5,9}[ \t]*REPLACE[ \t]*$/;

export function parseEditBlock(body: string): { patches: FilePatch[]; malformed: boolean } {
    const lines = body.split("\n");
    const patches: FilePatch[] = [];
    let state: "idle" | "search" | "replace" = "idle";
    let search: string[] = [];
    let replace: string[] = [];
    let malformed = false;

    for (const line of lines) {
        if (state === "idle") {
            if (SEARCH_MARK.test(line)) {
                state = "search";
                search = [];
                replace = [];
            } else if (line.trim()) {
                malformed = true;
            }
        } else if (state === "search") {
            if (DIVIDER_MARK.test(line)) state = "replace";
            else search.push(line);
        } else if (REPLACE_MARK.test(line)) {
            patches.push({ search: search.join("\n"), replace: replace.join("\n") });
            state = "idle";
        } else {
            replace.push(line);
        }
    }
    if (state !== "idle") malformed = true;
    return { patches: patches.filter((p) => p.search.trim().length > 0 || p.replace.length > 0), malformed };
}

interface ScanResult {
    blocks: ProtocolBlock[];
    /** Offset just after the last fully parsed block. */
    consumed: number;
    openPath?: string;
}

/** Scans `text` from `from`, returning every block whose closing tag has arrived. */
function scan(text: string, from: number): ScanResult {
    const blocks: ProtocolBlock[] = [];
    let consumed = from;
    let openPath: string | undefined;
    OPEN_TAG.lastIndex = from;
    let m: RegExpExecArray | null;

    while ((m = OPEN_TAG.exec(text)) !== null) {
        const [whole, tag, attrs, selfClose] = m;
        const contentStart = m.index + whole.length;

        if (tag === "delete") {
            const path = attr(attrs, "path");
            if (path) blocks.push({ kind: "delete", path: normalizePath(path) });
            consumed = contentStart;
            continue;
        }
        if (selfClose) {
            consumed = contentStart;
            continue;
        }

        // Inline form: <title>Foo</title> on one line.
        const closeRe = new RegExp(`</${tag}>`, "g");
        let closeIdx = -1;
        if (tag === "title" || tag === "summary" || tag === "deps") {
            closeRe.lastIndex = contentStart;
            const c = closeRe.exec(text);
            closeIdx = c ? c.index : -1;
        } else {
            // Code bodies: the closing tag must start a line, so code that merely
            // mentions "</file>" mid-line is not mistaken for the end.
            const lineClose = new RegExp(`\\n[ \\t]*</${tag}>`, "g");
            lineClose.lastIndex = contentStart - 1;
            const c = lineClose.exec(text);
            closeIdx = c ? c.index : -1;
        }

        if (closeIdx === -1) {
            if (tag === "file" || tag === "edit") {
                const p = attr(attrs, "path");
                if (p) openPath = normalizePath(p);
            }
            break;
        }

        const rawBody = text.slice(contentStart, closeIdx);
        const closeTagEnd = text.indexOf(">", closeIdx) + 1;
        consumed = closeTagEnd;
        OPEN_TAG.lastIndex = closeTagEnd;

        if (tag === "title") {
            const value = rawBody.trim();
            if (value) blocks.push({ kind: "title", value: value.slice(0, 120) });
        } else if (tag === "summary") {
            const value = rawBody.trim();
            if (value) blocks.push({ kind: "summary", value });
        } else if (tag === "deps") {
            blocks.push({ kind: "deps", deps: parseDepsBlock(rawBody) });
        } else {
            const path = attr(attrs, "path");
            if (!path) continue;
            const body = bodyOf(rawBody);
            if (tag === "file") {
                blocks.push({ kind: "file", path: normalizePath(path), code: body.endsWith("\n") ? body : `${body}\n` });
            } else {
                const { patches, malformed } = parseEditBlock(body);
                blocks.push({ kind: "edit", path: normalizePath(path), patches, malformed });
            }
        }
    }
    return { blocks, consumed, openPath };
}

/** True when text looks like protocol output rather than legacy JSON. */
export function looksLikeTaggedOutput(text: string): boolean {
    return /^[ \t]*<(file|edit|title|deps|summary)\b/m.test(text);
}

/** Strips an outer ```xml fence the model may wrap the whole answer in. */
function unwrapOuterFence(text: string): string {
    const trimmed = text.trim();
    const m = trimmed.match(/^```[\w-]*\n([\s\S]*?)\n```$/);
    return m ? m[1] : text;
}

export function parseTaggedOutput(raw: string): TaggedParseResult {
    const text = unwrapOuterFence(raw.replace(/\r\n/g, "\n"));
    const { blocks, openPath } = scan(text, 0);

    const files: Record<string, FileChange> = {};
    const deletes: string[] = [];
    const malformedEdits: string[] = [];
    let title: string | undefined;
    let summary = "";
    let dependencies: Record<string, string> | undefined;

    for (const block of blocks) {
        switch (block.kind) {
            case "title":
                title = block.value;
                break;
            case "summary":
                summary = block.value;
                break;
            case "deps":
                dependencies = { ...(dependencies ?? {}), ...block.deps };
                break;
            case "file":
                files[block.path] = { code: block.code };
                break;
            case "edit": {
                if (block.malformed && block.patches.length === 0) {
                    malformedEdits.push(block.path);
                    break;
                }
                const existing = files[block.path];
                if (existing?.code !== undefined) {
                    // An edit after a full write of the same file in one answer: apply later via patches.
                    files[block.path] = { code: existing.code, patches: block.patches };
                } else {
                    files[block.path] = { patches: [...(existing?.patches ?? []), ...block.patches] };
                }
                if (block.malformed) malformedEdits.push(block.path);
                break;
            }
            case "delete":
                deletes.push(block.path);
                break;
        }
    }

    return {
        assistantMessage: summary || "Done — your app has been updated.",
        ...(title ? { title } : {}),
        files,
        ...(dependencies ? { dependencies } : {}),
        deletes,
        malformedEdits,
        ...(openPath ? { truncatedPath: openPath } : {}),
        complete: !openPath && /<\/summary>\s*$/.test(text.trim()),
    };
}

/**
 * Incremental parser for streaming: feed the accumulated text after every
 * chunk and get back only the blocks that completed since the last call.
 */
export function createTaggedStreamParser(): {
    push: (accumulated: string) => ProtocolBlock[];
} {
    let consumed = 0;
    return {
        push(accumulated: string) {
            const text = accumulated.replace(/\r\n/g, "\n");
            if (text.length < consumed) consumed = 0;
            const result = scan(text, consumed);
            consumed = result.consumed;
            return result.blocks;
        },
    };
}

export interface FailedEdit {
    path: string;
    search: string;
    replace: string;
    reason: "file_missing" | "no_match";
}

/** Files the model may never delete (the app would not boot without them). */
const UNDELETABLE = new Set(["/index.html", "/src/main.jsx", "/package.json", "/vite.config.js", "/src/App.jsx"]);

/**
 * Applies parsed changes to the current files and reports every edit that did
 * not apply, so the caller can repair exactly those instead of failing silently.
 */
export function applyProtocolChanges(
    existing: Record<string, { code: string }>,
    parsed: Pick<TaggedParseResult, "files" | "deletes">,
    applyPatch: (code: string, patch: FilePatch) => { success: boolean; code: string },
    canonicalize: (path: string) => string = (p) => p
): {
    files: Record<string, { code: string }>;
    failedEdits: FailedEdit[];
    changedPaths: string[];
    deletedPaths: string[];
} {
    const files: Record<string, { code: string }> = { ...existing };
    const failedEdits: FailedEdit[] = [];
    const changed = new Set<string>();
    const deletedPaths: string[] = [];

    for (const [rawPath, change] of Object.entries(parsed.files)) {
        const path = canonicalize(rawPath);
        let code: string | undefined = typeof change.code === "string" ? change.code : files[path]?.code;

        if (Array.isArray(change.patches) && change.patches.length > 0) {
            if (code === undefined) {
                for (const p of change.patches) {
                    failedEdits.push({ path, search: p.search, replace: p.replace, reason: "file_missing" });
                }
                continue;
            }
            for (const patch of change.patches) {
                const result = applyPatch(code, patch);
                if (result.success) code = result.code;
                else failedEdits.push({ path, search: patch.search, replace: patch.replace, reason: "no_match" });
            }
        }
        if (typeof code === "string" && code !== files[path]?.code) {
            files[path] = { code };
            changed.add(path);
        }
    }

    for (const rawPath of parsed.deletes) {
        const path = canonicalize(rawPath);
        if (UNDELETABLE.has(path) || !files[path]) continue;
        delete files[path];
        deletedPaths.push(path);
        changed.delete(path);
    }

    return { files, failedEdits, changedPaths: [...changed], deletedPaths };
}
