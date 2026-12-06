export type RegistryCategory = "primitive" | "layout" | "motion";

export interface RegistryComponentEntry {
    /** Stable slug identifier used by Design Architect (e.g. "button", "bento-grid"). */
    id: string;
    /** Canonical project path where this component lives (e.g. "/src/components/ui/button.jsx"). */
    filePath: string;
    /** Grouping for prompt curation & catalog browsing. */
    category: RegistryCategory;
    /** Human-readable component name. */
    title: string;
    /** Short usage summary for architect/model selection. */
    summary: string;
    /** Named exports exposed by this module. */
    exports: string[];
    /** Extra npm dependencies beyond React, Lucide, clsx, tailwind-merge (if any). */
    dependencies: string[];
    /** Complete React 19 JSX implementation consuming semantic CSS custom properties. */
    code: string;
}
