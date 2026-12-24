import { EditorView } from "@codemirror/view";
import { HighlightStyle, syntaxHighlighting } from "@codemirror/language";
import { tags } from "@lezer/highlight";
import { javascript } from "@codemirror/lang-javascript";
import { html } from "@codemirror/lang-html";
import { css } from "@codemirror/lang-css";
import { json } from "@codemirror/lang-json";
import { Extension } from "@codemirror/state";

/**
 * Code editor theme. Colours are CSS variables, so it follows light and dark without a remount.
 */
export const shadcnCodeTheme: Extension = EditorView.theme(
    {
        "&": {
            backgroundColor: "var(--z-surface) !important",
            color: "var(--z-ink)",
            height: "100%",
        },
        ".cm-scroller": {
            fontFamily:
                'var(--font-mono, ui-monospace, SFMono-Regular, Menlo, Monaco, Consolas, "Liberation Mono", "Courier New", monospace)',
            fontSize: "13px",
            lineHeight: "1.65",
            overflow: "auto",
            scrollbarWidth: "thin",
            scrollbarColor: "var(--z-line) transparent",
        },
        ".cm-content": {
            caretColor: "var(--z-ink)",
            padding: "12px 0",
        },
        "&.cm-focused .cm-cursor": {
            borderLeftColor: "var(--z-ink)",
            borderLeftWidth: "1.5px",
        },
        "&.cm-focused .cm-selectionBackground, ::selection": {
            backgroundColor: "color-mix(in srgb, var(--z-ink) 14%, transparent) !important",
        },
        ".cm-selectionMatch": {
            backgroundColor: "color-mix(in srgb, var(--z-ink) 8%, transparent) !important",
        },
        ".cm-gutters": {
            backgroundColor: "var(--z-surface) !important",
            color: "var(--z-muted)",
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
            backgroundColor: "color-mix(in srgb, var(--z-ink) 4.5%, transparent) !important",
            color: "var(--z-ink) !important",
            fontWeight: "500",
        },
        ".cm-activeLine": {
            backgroundColor: "color-mix(in srgb, var(--z-ink) 4.5%, transparent) !important",
        },
        ".cm-foldGutter": {
            color: "var(--z-muted)",
            paddingLeft: "2px",
        },
        ".cm-foldGutter:hover": {
            color: "var(--z-muted)",
        },
        ".cm-foldPlaceholder": {
            backgroundColor: "color-mix(in srgb, var(--z-ink) 8%, transparent)",
            border: "1px solid var(--z-line)",
            color: "var(--z-muted)",
            padding: "0 5px",
            borderRadius: "4px",
        },
        ".cm-panels": {
            backgroundColor: "var(--z-sunken)",
            color: "var(--z-ink)",
            borderTop: "1px solid var(--z-line)",
        },
        ".cm-panels.cm-panels-top": {
            borderBottom: "1px solid var(--z-line)",
        },
        ".cm-search": {
            backgroundColor: "var(--z-sunken) !important",
            color: "var(--z-ink) !important",
            padding: "8px 12px !important",
            gap: "6px",
        },
        ".cm-search input": {
            backgroundColor: "var(--z-surface) !important",
            border: "1px solid var(--z-line) !important",
            color: "var(--z-ink) !important",
            borderRadius: "6px",
            padding: "3px 8px",
        },
        ".cm-search button": {
            backgroundColor: "color-mix(in srgb, var(--z-ink) 8%, transparent) !important",
            backgroundImage: "none",
            border: "1px solid var(--z-line) !important",
            color: "var(--z-ink) !important",
            borderRadius: "6px",
            padding: "3px 8px",
            cursor: "pointer",
        },
        ".cm-tooltip": {
            backgroundColor: "var(--z-sunken) !important",
            border: "1px solid var(--z-line) !important",
            borderRadius: "8px",
            color: "var(--z-ink) !important",
        },
    },
    {}
);

/**
 * Backwards-compatible alias kept for existing callers and tests.
 */
export const pureBlackTheme = shadcnCodeTheme;

/** Syntax colours come from the ribbon: tangerine keywords, gold strings, sky tags. */
export const shadcnSyntaxHighlighting: Extension = syntaxHighlighting(
    HighlightStyle.define([
        {
            tag: [tags.keyword, tags.controlKeyword, tags.operatorKeyword, tags.moduleKeyword],
            color: "var(--code-keyword)",
        },
        {
            tag: [tags.function(tags.variableName), tags.function(tags.propertyName)],
            color: "var(--z-ink)",
            fontWeight: "500",
        },
        {
            tag: [tags.tagName, tags.heading],
            color: "var(--code-tag)",
        },
        {
            tag: [tags.attributeName],
            color: "var(--code-keyword)",
        },
        {
            tag: [tags.propertyName],
            color: "var(--z-ink)",
        },
        {
            tag: [tags.definition(tags.variableName)],
            color: "var(--z-ink)",
        },
        {
            tag: [tags.string, tags.special(tags.string), tags.attributeValue],
            color: "var(--code-string)",
        },
        {
            tag: [tags.number, tags.integer, tags.float, tags.bool, tags.atom, tags.null],
            color: "var(--code-number)",
        },
        {
            tag: [tags.typeName, tags.className, tags.labelName],
            color: "var(--z-ink)",
        },
        {
            tag: [tags.operator, tags.derefOperator],
            color: "var(--z-ink)",
        },
        {
            tag: [tags.brace, tags.bracket, tags.punctuation, tags.separator],
            color: "var(--z-muted)",
        },
        {
            tag: [tags.variableName, tags.name, tags.character],
            color: "var(--z-ink)",
        },
        {
            tag: [tags.comment, tags.lineComment, tags.blockComment, tags.docComment],
            color: "var(--code-comment)",
            fontStyle: "italic",
        },
        {
            tag: [tags.meta, tags.annotation, tags.modifier],
            color: "var(--z-ink)",
        },
        {
            tag: tags.link,
            color: "var(--code-string)",
            textDecoration: "underline",
        },
        {
            tag: tags.invalid,
            color: "var(--z-bad)",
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
