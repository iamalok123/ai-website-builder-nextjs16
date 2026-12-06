import { PRIMITIVE_REGISTRY_ENTRIES } from "./primitives";
import { MOTION_REGISTRY_ENTRIES } from "./motion-blocks";
import type { RegistryComponentEntry } from "./types";

export type { RegistryCategory, RegistryComponentEntry } from "./types";

export const DESIGN_REGISTRY_CATALOG: readonly RegistryComponentEntry[] = [
    ...PRIMITIVE_REGISTRY_ENTRIES,
    ...MOTION_REGISTRY_ENTRIES,
];

const ENTRY_BY_ID = new Map<string, RegistryComponentEntry>(
    DESIGN_REGISTRY_CATALOG.map((entry) => [entry.id, entry])
);

const ENTRY_BY_CANONICAL_STEM = new Map<string, RegistryComponentEntry>(
    DESIGN_REGISTRY_CATALOG.map((entry) => [
        entry.filePath.replace(/^\/src\//, "").replace(/\.(jsx|js|tsx|ts)$/, "").toLowerCase(),
        entry,
    ])
);

const ENTRY_BY_BASENAME = new Map<string, RegistryComponentEntry>(
    DESIGN_REGISTRY_CATALOG.map((entry) => [
        entry.id.toLowerCase(),
        entry,
    ])
);

/**
 * Returns a concise multi-line catalog index for the lightweight Design Architect
 * so component selection takes minimal tokens and 0ms lookup overhead.
 */
export function getRegistryCatalogSummary(): string {
    return DESIGN_REGISTRY_CATALOG.map(
        (entry) =>
            `- "${entry.id}" (${entry.category}) -> ${entry.filePath} [exports: ${entry.exports.join(", ")}]: ${entry.summary}`
    ).join("\n");
}

/**
 * Retrieves curated React 19 component source snippets for a deduplicated selection
 * of component IDs (capped cleanly to protect prompt token budgets).
 */
export function retrieveRegistrySnippets(ids: string[], maxItems = 5): RegistryComponentEntry[] {
    const selected: RegistryComponentEntry[] = [];
    const seen = new Set<string>();

    for (const rawId of ids) {
        const cleanId = rawId.trim().toLowerCase();
        if (!cleanId || seen.has(cleanId)) continue;
        const match = ENTRY_BY_ID.get(cleanId);
        if (match) {
            seen.add(cleanId);
            selected.push(match);
            if (selected.length >= maxItems) break;
        }
    }

    return selected;
}

/**
 * Resolves any component import specifier (e.g. "./components/ui/button",
 * "@/components/motion/bento-grid", "../components/ui/dialog.jsx", or "components/ui/card")
 * back to its curated registry definition for automatic build hydration if omitted by the LLM.
 */
export function findRegistryComponentByImportPath(
    specifier: string
): RegistryComponentEntry | undefined {
    const trimmed = specifier.trim();
    if (!trimmed) return undefined;

    const normalized = trimmed
        .replace(/^@\//, "")
        .replace(/^\//, "")
        .replace(/^(?:\.\.?\/)+/, "")
        .replace(/^src\//, "")
        .replace(/\.(jsx|js|tsx|ts)$/, "")
        .toLowerCase();

    const byStem = ENTRY_BY_CANONICAL_STEM.get(normalized);
    if (byStem) return byStem;

    if (
        normalized.startsWith("components/ui/") ||
        normalized.startsWith("components/motion/") ||
        normalized.startsWith("ui/") ||
        normalized.startsWith("motion/")
    ) {
        const base = normalized.split("/").pop();
        if (base) {
            return ENTRY_BY_BASENAME.get(base);
        }
    }

    return undefined;
}
