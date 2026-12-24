import type { RepairIssue } from "@/lib/prompts-v2";

const SEED_PATH = "/src/data/seed.json";
const LIST_CALL = /\bapi\s*\.\s*list\(\s*["'`]([\w-]+)["'`]/g;
const MAX_CONTEXT_CHARS = 40_000;

type Files = Record<string, { code: string }>;

const appFiles = (files: Files) =>
    Object.entries(files).filter(([path]) => /^\/src\/.*\.(jsx?|tsx?)$/.test(path) && path !== "/src/lib/api.js");

/** Collections the screens load through the kit's api client. */
export function collectionsReadBy(files: Files): string[] {
    const names = new Set<string>();
    for (const [, file] of appFiles(files)) {
        for (const match of file.code.matchAll(LIST_CALL)) names.add(match[1]);
    }
    return [...names];
}

/**
 * A new app that loads records but ships none opens on an empty screen. One filled
 * collection is enough to pass: orders or messages may rightly start empty.
 */
export function findMissingSeedData(files: Files): RepairIssue[] {
    const collections = collectionsReadBy(files);
    if (collections.length === 0) return [];
    try {
        const seed = JSON.parse(files[SEED_PATH]?.code ?? "{}") as Record<string, unknown>;
        if (Object.values(seed).some((rows) => Array.isArray(rows) && rows.length > 0)) return [];
    } catch {
        return []; // Broken JSON is reported by the syntax check.
    }
    return [
        {
            path: SEED_PATH,
            message: `The app loads ${collections.map((name) => `"${name}"`).join(", ")} but there are no starting records, so it opens empty. Write the complete file as { "<collection>": [records] } with 6-10 varied, believable records for each main collection. Every record needs a string "id" and every field the code below reads, with the same names, types and category values.`,
        },
    ];
}

/** The code that reads the records, so a repair can match field names exactly. */
export function seedRepairContext(files: Files): string {
    let text = "";
    const readers = appFiles(files).filter(([path]) => !path.startsWith("/src/components/ui/") && !path.startsWith("/src/lib/"));
    for (const [path, file] of readers) {
        if (text.length + file.code.length > MAX_CONTEXT_CHARS) continue;
        text += `\n--- ${path} ---\n${file.code}`;
    }
    return text ? `Code that uses the records (for reference, do not output it):${text}` : "";
}
