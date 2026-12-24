/** Console lines and errors reported by the preview frame, shown in the Logs tab. */
export type PreviewLogLevel = "log" | "info" | "warn" | "error";

export interface PreviewLogEntry {
    id: number;
    at: number;
    level: PreviewLogLevel;
    text: string;
}

const LEVELS: PreviewLogLevel[] = ["log", "info", "warn", "error"];
const MAX_ENTRIES = 200;
const MAX_TEXT = 1000;

let nextId = 0;

/** The frame runs generated code, so everything it sends is checked and cut to size. */
export function readPreviewLog(data: { level?: unknown; text?: unknown }): Omit<PreviewLogEntry, "id" | "at"> | null {
    if (typeof data.text !== "string" || !data.text.trim()) return null;
    const level = LEVELS.find((name) => name === data.level) ?? "log";
    return { level, text: data.text.trim().slice(0, MAX_TEXT) };
}

export function appendPreviewLog(
    entries: PreviewLogEntry[],
    entry: Omit<PreviewLogEntry, "id" | "at">,
    at = Date.now()
): PreviewLogEntry[] {
    return [...entries, { ...entry, id: ++nextId, at }].slice(-MAX_ENTRIES);
}
