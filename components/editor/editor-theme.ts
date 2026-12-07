import { EditorView } from "@codemirror/view";
import { HighlightStyle, syntaxHighlighting } from "@codemirror/language";
import { tags } from "@lezer/highlight";
import { javascript } from "@codemirror/lang-javascript";
import { html } from "@codemirror/lang-html";
import { css } from "@codemirror/lang-css";
import { json } from "@codemirror/lang-json";
import { Extension } from "@codemirror/state";

/**
 * shadcn Base-Vega Dark Code Theme for CodeMirror 6
 * Matte neutral obsidian surface (#141416) with borderless gutter alignment,
 * subtle neutral active-line band, and refined high-legibility syntax colors.
 */
export const shadcnCodeTheme: Extension = EditorView.theme(
    {
        "&": {
            backgroundColor: "#141416 !important",
            color: "#e6edf3",
            height: "100%",
        },
        ".cm-scroller": {
            fontFamily:
                'var(--font-mono, ui-monospace, SFMono-Regular, Menlo, Monaco, Consolas, "Liberation Mono", "Courier New", monospace)',
            fontSize: "13px",
            lineHeight: "1.65",
            overflow: "auto",
            scrollbarWidth: "thin",
            scrollbarColor: "rgba(161, 161, 170, 0.28) transparent",
        },
        ".cm-content": {
            caretColor: "#fafafa",
            padding: "12px 0",
        },
        "&.cm-focused .cm-cursor": {
            borderLeftColor: "#fafafa",
            borderLeftWidth: "1.5px",
        },
        "&.cm-focused .cm-selectionBackground, ::selection": {
            backgroundColor: "rgba(255, 255, 255, 0.14) !important",
        },
        ".cm-selectionMatch": {
            backgroundColor: "rgba(255, 255, 255, 0.08) !important",
        },
        ".cm-gutters": {
            backgroundColor: "#141416 !important",
            color: "#6e7681",
            borderRight: "none",
            paddingLeft: "6px",
            paddingRight: "14px",
            minWidth: "46px",
            fontVariantNumeric: "tabular-nums",
            userSelect: "none",
        },
        ".cm-gutterElement": {
            textAlign: "right",
        },
        ".cm-activeLineGutter": {
            backgroundColor: "rgba(255, 255, 255, 0.045) !important",
            color: "#e4e4e7 !important",
            fontWeight: "500",
        },
        ".cm-activeLine": {
            backgroundColor: "rgba(255, 255, 255, 0.045) !important",
        },
        ".cm-foldGutter": {
            color: "#52525b",
            paddingLeft: "2px",
        },
        ".cm-foldGutter:hover": {
            color: "#a1a1aa",
        },
        ".cm-foldPlaceholder": {
            backgroundColor: "rgba(255, 255, 255, 0.08)",
            border: "1px solid rgba(255, 255, 255, 0.1)",
            color: "#a1a1aa",
            padding: "0 5px",
            borderRadius: "4px",
        },
        ".cm-panels": {
            backgroundColor: "#18181b",
            color: "#fafafa",
            borderTop: "1px solid rgba(255, 255, 255, 0.08)",
        },
        ".cm-panels.cm-panels-top": {
            borderBottom: "1px solid rgba(255, 255, 255, 0.08)",
        },
        ".cm-search": {
            backgroundColor: "#18181b !important",
            color: "#fafafa !important",
            padding: "8px 12px !important",
            gap: "6px",
        },
        ".cm-search input": {
            backgroundColor: "#09090b !important",
            border: "1px solid rgba(255, 255, 255, 0.14) !important",
            color: "#fafafa !important",
            borderRadius: "6px",
            padding: "3px 8px",
        },
        ".cm-search button": {
            backgroundColor: "rgba(255, 255, 255, 0.08) !important",
            border: "1px solid rgba(255, 255, 255, 0.08) !important",
            color: "#e4e4e7 !important",
            borderRadius: "6px",
            padding: "3px 8px",
            cursor: "pointer",
        },
        ".cm-tooltip": {
            backgroundColor: "#18181b !important",
            border: "1px solid rgba(255, 255, 255, 0.12) !important",
            borderRadius: "8px",
            color: "#fafafa !important",
        },
    },
    { dark: true }
);

/**
 * Backwards-compatible alias kept for existing callers and tests.
 */
export const pureBlackTheme = shadcnCodeTheme;

/**
 * Refined Dark Neutral Syntax Highlighting (matching shadcn CodeBlock dark aesthetics).
 */
export const shadcnSyntaxHighlighting: Extension = syntaxHighlighting(
    HighlightStyle.define([
        // Keywords & Control Flow: Soft Coral (#ff7b72)
        {
            tag: [tags.keyword, tags.controlKeyword, tags.operatorKeyword, tags.moduleKeyword],
            color: "#ff7b72",
        },
        // Functions & Methods: Soft Lavender (#d2a8ff)
        {
            tag: [tags.function(tags.variableName), tags.function(tags.propertyName)],
            color: "#d2a8ff",
            fontWeight: "500",
        },
        // JSX / HTML Tag Names: Crisp Mint (#7ee787)
        {
            tag: [tags.tagName, tags.heading],
            color: "#7ee787",
        },
        // JSX / HTML Attributes: Soft Sky Blue (#79c0ff)
        {
            tag: [tags.attributeName],
            color: "#79c0ff",
        },
        // Object Properties & Fields: Clean Off-White (#e6edf3)
        {
            tag: [tags.propertyName],
            color: "#e6edf3",
        },
        // Parameters & Local Definitions: Warm Peach (#ffa657)
        {
            tag: [tags.definition(tags.variableName)],
            color: "#ffa657",
        },
        // Strings & Attribute Values: Ice Blue (#a5d6ff)
        {
            tag: [tags.string, tags.special(tags.string), tags.attributeValue],
            color: "#a5d6ff",
        },
        // Numbers, Booleans, Constants: Crisp Azure (#79c0ff)
        {
            tag: [tags.number, tags.integer, tags.float, tags.bool, tags.atom, tags.null],
            color: "#79c0ff",
        },
        // Types & Classes: Warm Amber (#ffa657)
        {
            tag: [tags.typeName, tags.className, tags.labelName],
            color: "#ffa657",
        },
        // Operators: Soft Coral / Slate (#e6edf3)
        {
            tag: [tags.operator, tags.derefOperator],
            color: "#e6edf3",
        },
        // Brackets & Punctuation: Muted Zinc (#a1a1aa)
        {
            tag: [tags.brace, tags.bracket, tags.punctuation, tags.separator],
            color: "#a1a1aa",
        },
        // Variables & Identifiers: Clean Zinc Off-White (#e6edf3)
        {
            tag: [tags.variableName, tags.name, tags.character],
            color: "#e6edf3",
        },
        // Comments: Subtle Muted Gray (#6e7681)
        {
            tag: [tags.comment, tags.lineComment, tags.blockComment, tags.docComment],
            color: "#6e7681",
            fontStyle: "italic",
        },
        // Meta / Decorators: Lavender (#d2a8ff)
        {
            tag: [tags.meta, tags.annotation, tags.modifier],
            color: "#d2a8ff",
        },
        // Links: Underlined Ice Blue (#a5d6ff)
        {
            tag: tags.link,
            color: "#a5d6ff",
            textDecoration: "underline",
        },
        // Invalid syntax: Warning Rose (#fda4af)
        {
            tag: tags.invalid,
            color: "#fda4af",
            textDecoration: "underline wavy",
        },
    ])
);

export const brightSyntaxHighlighting = shadcnSyntaxHighlighting;

/**
 * Resolves CodeMirror 6 language parser extension from file extension
 */
export function getLanguageExtension(filePath: string): Extension[] {
    const lower = filePath.toLowerCase();
    if (lower.endsWith(".tsx")) {
        return [javascript({ jsx: true, typescript: true })];
    }
    if (lower.endsWith(".ts")) {
        return [javascript({ jsx: false, typescript: true })];
    }
    if (lower.endsWith(".jsx")) {
        return [javascript({ jsx: true, typescript: false })];
    }
    if (lower.endsWith(".js") || lower.endsWith(".mjs") || lower.endsWith(".cjs")) {
        return [javascript({ jsx: false, typescript: false })];
    }
    if (lower.endsWith(".html") || lower.endsWith(".svg")) {
        return [html()];
    }
    if (lower.endsWith(".css") || lower.endsWith(".scss") || lower.endsWith(".less")) {
        return [css()];
    }
    if (lower.endsWith(".json") || lower.endsWith(".jsonc")) {
        return [json()];
    }
    return [];
}

/**
 * Human-readable language descriptor for status bar
 */
export function getLanguageName(filePath: string): string {
    const lower = filePath.toLowerCase();
    if (lower.endsWith(".tsx")) return "TypeScript JSX";
    if (lower.endsWith(".ts")) return "TypeScript";
    if (lower.endsWith(".jsx")) return "React JSX";
    if (lower.endsWith(".js") || lower.endsWith(".mjs")) return "JavaScript";
    if (lower.endsWith(".html")) return "HTML";
    if (lower.endsWith(".svg")) return "SVG XML";
    if (lower.endsWith(".css")) return "CSS";
    if (lower.endsWith(".json")) return "JSON";
    if (lower.endsWith(".md")) return "Markdown";
    return "Plain Text";
}

/**
 * Format raw byte size into human readable string
 */
export function formatBytes(bytes: number): string {
    if (bytes === 0) return "0 B";
    if (bytes < 1024) return `${bytes} B`;
    const kb = (bytes / 1024).toFixed(1);
    return `${kb} KB`;
}
