import type { DesignSpec } from "@/lib/design-architect";
import { buildGoogleFontsStylesheetUrl } from "@/lib/design-architect";
import { findRegistryComponentByImportPath } from "@/lib/design-registry";
import { normalizeCssForTailwindV4, stripTailwindCdnScript } from "@/lib/e2b-scripts";

const STATIC_IMPORT_REGEX =
    /^\s*import\s+(?:[\s\S]*?\s+from\s+)?["']([^"']+)["']\s*;?/gm;

function computeRelativeImportPath(fromFile: string, targetFile: string): string {
    const cleanFrom = fromFile.startsWith("/") ? fromFile.slice(1) : fromFile;
    const cleanTarget = targetFile.startsWith("/") ? targetFile.slice(1) : targetFile;

    const fromParts = cleanFrom.split("/").slice(0, -1);
    const targetParts = cleanTarget.split("/");

    let common = 0;
    while (
        common < fromParts.length &&
        common < targetParts.length - 1 &&
        fromParts[common] === targetParts[common]
    ) {
        common++;
    }

    const ups = fromParts.length - common;
    const prefix = ups === 0 ? "./" : "../".repeat(ups);
    return `${prefix}${targetParts.slice(common).join("/")}`;
}

function ensureViewportMetaTag(html: string): string {
    if (/<meta\b[^>]*name\s*=\s*["']viewport["'][^>]*>/i.test(html)) {
        return html;
    }
    const viewportTag = '    <meta name="viewport" content="width=device-width, initial-scale=1.0" />';
    if (/<head\b[^>]*>/i.test(html)) {
        return html.replace(/<head\b[^>]*>/i, (m) => `${m}\n${viewportTag}`);
    }
    if (/<\/head>/i.test(html)) {
        return html.replace(/<\/head>/i, `${viewportTag}\n  </head>`);
    }
    return html;
}

function ensureGoogleFontsInHtml(html: string, designSpec?: DesignSpec | null): string {
    if (!designSpec) return html;
    if (/fonts\.googleapis\.com\/css2?/i.test(html)) {
        return html;
    }
    const fontsHref = buildGoogleFontsStylesheetUrl(designSpec.typography);
    if (!fontsHref) return html;

    const fontLinks = [
        '    <link rel="preconnect" href="https://fonts.googleapis.com" />',
        '    <link rel="preconnect" href="https://fonts.gstatic.com" crossorigin />',
        `    <link rel="stylesheet" href="${fontsHref}" />`,
    ].join("\n");

    if (/<\/head>/i.test(html)) {
        return html.replace(/<\/head>/i, `${fontLinks}\n  </head>`);
    }
    return `${fontLinks}\n${html}`;
}

function ensureBodyTokenBinding(css: string): string {
    if (!/--bg\s*:/.test(css) || !/--ink\s*:/.test(css)) {
        return css;
    }
    if (/\bbody\s*\{[\s\S]*background(?:-color)?\s*:/i.test(css)) {
        return css;
    }
    return `${css.trimEnd()}\n\nbody {\n  background-color: var(--bg);\n  color: var(--ink);\n  font-family: var(--font-sans, system-ui, sans-serif);\n}\n`;
}

/**
 * Deterministically validates & self-hydrates web workspace files before Babel AST compilation:
 * - Preserves Python projects untouched
 * - Enforces viewport meta, Google Fonts links (when DesignSpec present), and strips Tailwind Play CDN
 * - Normalizes CSS to Tailwind v4 (`@import "tailwindcss";` before `:root` / `@theme`)
 * - Auto-hydrates any imported `@/components/ui/*` or `components/motion/*` files from the
 *   local curated Design Registry and resolves `@/` aliases to exact Vite-safe relative paths
 */
export function validateAndHydrateDesignFiles(
    files: Record<string, { code: string }>,
    designSpec?: DesignSpec | null
): Record<string, { code: string }> {
    const out: Record<string, { code: string }> = {};
    for (const [k, v] of Object.entries(files)) {
        out[k] = { code: v.code };
    }

    const isPython = Object.keys(out).some(
        (p) => p.endsWith(".py") || p === "/requirements.txt"
    );
    if (isPython) {
        return out;
    }

    if (out["/index.html"]) {
        let html = stripTailwindCdnScript(out["/index.html"].code);
        html = ensureViewportMetaTag(html);
        html = ensureGoogleFontsInHtml(html, designSpec);
        out["/index.html"] = { code: html };
    }

    for (const cssPath of ["/src/index.css", "/index.css"] as const) {
        if (out[cssPath]) {
            let css = normalizeCssForTailwindV4(out[cssPath].code);
            css = ensureBodyTokenBinding(css);
            out[cssPath] = { code: css };
        }
    }

    const sourcePaths = Object.keys(out).filter((p) =>
        /\.(jsx|js|tsx|ts)$/i.test(p)
    );

    for (const filePath of sourcePaths) {
        const originalCode = out[filePath].code;
        let updatedCode = originalCode;
        const specifiersToRewrite: Array<{ from: string; to: string }> = [];

        let match: RegExpExecArray | null;
        STATIC_IMPORT_REGEX.lastIndex = 0;
        while ((match = STATIC_IMPORT_REGEX.exec(originalCode)) !== null) {
            const specifier = match[1];
            const registryEntry = findRegistryComponentByImportPath(specifier);
            if (registryEntry) {
                if (!out[registryEntry.filePath]) {
                    out[registryEntry.filePath] = { code: registryEntry.code };
                }
                if (specifier.startsWith("@/")) {
                    const relPath = computeRelativeImportPath(
                        filePath,
                        registryEntry.filePath
                    );
                    specifiersToRewrite.push({ from: specifier, to: relPath });
                }
                continue;
            }

            if (specifier === "@/lib/utils" || specifier === "@/lib/utils.js") {
                const relUtils = computeRelativeImportPath(filePath, "/src/lib/utils.js");
                specifiersToRewrite.push({ from: specifier, to: relUtils });
            } else if (specifier.startsWith("@/")) {
                const guessedTarget = `/src/${specifier.slice(2)}`;
                const relTarget = computeRelativeImportPath(filePath, guessedTarget);
                specifiersToRewrite.push({ from: specifier, to: relTarget });
            }
        }

        for (const rewrite of specifiersToRewrite) {
            updatedCode = updatedCode
                .replaceAll(`"${rewrite.from}"`, `"${rewrite.to}"`)
                .replaceAll(`'${rewrite.from}'`, `'${rewrite.to}'`);
        }

        if (updatedCode !== originalCode) {
            out[filePath] = { code: updatedCode };
        }
    }

    return out;
}
