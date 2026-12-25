import type { DesignSpec } from "@/lib/design-architect";
import { buildDarkTokensCss, buildGoogleFontsStylesheetUrl } from "@/lib/design-architect";
import { findRegistryComponentByImportPath } from "@/lib/design-registry";
import { PREWARMED_V2_UI_DEPENDENCIES, normalizeCssForTailwindV4, stripTailwindCdnScript } from "@/lib/e2b-scripts";

const STATIC_IMPORT_REGEX =
    /^[ \t]{0,200}import\s{1,20}(?:[^\s'";][^'";]{0,3000}?\s{1,20}from\s{1,20})?["']([^"']+)["']\s{0,20};?/gm;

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

function ensureTailwindV4ThemeBridge(css: string): string {
    const hasCanonicalRoot = /--background\s*:/.test(css) && /--foreground\s*:/.test(css);
    const hasLegacyRoot = /--bg\s*:/.test(css) && /--ink\s*:/.test(css);
    if (!hasCanonicalRoot && !hasLegacyRoot) {
        return css;
    }

    let updated = css;
    if (!/--color-border\s*:/.test(updated) && !/@theme\b[\s\S]*--color-background\s*:/.test(updated)) {
        const themeBlock = hasCanonicalRoot
            ? `@theme inline {
  --color-background: var(--background);
  --color-foreground: var(--foreground);
  --color-card: var(--card, var(--background));
  --color-card-foreground: var(--card-foreground, var(--foreground));
  --color-muted: var(--muted, var(--background));
  --color-muted-foreground: var(--muted-foreground, var(--foreground));
  --color-accent: var(--accent, var(--foreground));
  --color-accent-foreground: var(--accent-foreground, #ffffff);
  --color-border: var(--border, #e5e7eb);
}`
            : `@theme inline {
  --color-background: var(--bg);
  --color-foreground: var(--ink);
  --color-card: var(--surface, var(--bg));
  --color-card-foreground: var(--ink);
  --color-muted: var(--surface-elevated, var(--surface, var(--bg)));
  --color-muted-foreground: var(--muted, var(--ink));
  --color-accent: var(--accent, var(--ink));
  --color-accent-foreground: var(--accent-foreground, #ffffff);
  --color-border: var(--border, #e5e7eb);
}`;
        updated = `${updated.trimEnd()}\n\n${themeBlock}\n`;
    }

    return updated;
}

function ensureBodyTokenBinding(css: string): string {
    let updated = ensureTailwindV4ThemeBridge(css);
    const hasCanonical = /--background\s*:/.test(updated) && /--foreground\s*:/.test(updated);
    const hasLegacy = /--bg\s*:/.test(updated) && /--ink\s*:/.test(updated);
    if (!hasCanonical && !hasLegacy) {
        return updated;
    }
    if (/\bbody\s*\{[\s\S]*background(?:-color)?\s*:/i.test(updated)) {
        return updated;
    }
    const bgVar = hasCanonical ? "var(--background)" : "var(--bg)";
    const fgVar = hasCanonical ? "var(--foreground)" : "var(--ink)";
    updated = `${updated.trimEnd()}\n\nbody {\n  background-color: ${bgVar};\n  color: ${fgVar};\n  font-family: var(--font-sans, system-ui, sans-serif);\n}\n`;
    return updated;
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
            // The theme button does nothing without a dark set of colours.
            if (designSpec && /--background\s*:/.test(css) && !/(?:^|[}\s])\.dark\s*\{/.test(css)) {
                css = `${css.trimEnd()}\n\n${buildDarkTokensCss(designSpec)}\n`;
            }
            out[cssPath] = { code: css };
        }
    }

    const processedPaths = new Set<string>();
    const fileQueue = Object.keys(out).filter((p) =>
        /\.(jsx|js|tsx|ts)$/i.test(p)
    );
    const detectedUiPackages = new Set<string>();

    while (fileQueue.length > 0) {
        const filePath = fileQueue.shift()!;
        if (processedPaths.has(filePath) || !out[filePath]) continue;
        processedPaths.add(filePath);

        const originalCode = out[filePath].code;
        let updatedCode = originalCode;
        const specifiersToRewrite = new Map<string, string>();

        let match: RegExpExecArray | null;
        STATIC_IMPORT_REGEX.lastIndex = 0;
        while ((match = STATIC_IMPORT_REGEX.exec(originalCode)) !== null) {
            const specifier = match[1];
            const registryEntry = findRegistryComponentByImportPath(specifier);
            if (registryEntry) {
                if (!out[registryEntry.filePath]) {
                    out[registryEntry.filePath] = { code: registryEntry.code };
                    fileQueue.push(registryEntry.filePath);
                }
                if (specifier.startsWith("@/")) {
                    const relPath = computeRelativeImportPath(
                        filePath,
                        registryEntry.filePath
                    );
                    specifiersToRewrite.set(specifier, relPath);
                }
                continue;
            }

            if (specifier === "@/lib/utils" || specifier === "@/lib/utils.js") {
                const relUtils = computeRelativeImportPath(filePath, "/src/lib/utils.js");
                specifiersToRewrite.set(specifier, relUtils);
                continue;
            }
            if (specifier.startsWith("@/")) {
                const guessedTarget = `/src/${specifier.slice(2)}`;
                const relTarget = computeRelativeImportPath(filePath, guessedTarget);
                specifiersToRewrite.set(specifier, relTarget);
                continue;
            }

            // Ensure any imported v2 UI package (e.g. "motion/react", "@radix-ui/react-dialog") is declared in package.json
            const pkgName = specifier.startsWith("@")
                ? specifier.split("/").slice(0, 2).join("/")
                : specifier.split("/")[0];
            if (pkgName && pkgName in PREWARMED_V2_UI_DEPENDENCIES) {
                detectedUiPackages.add(pkgName);
            }
        }

        for (const [fromSpec, toSpec] of specifiersToRewrite.entries()) {
            updatedCode = updatedCode
                .replaceAll(`"${fromSpec}"`, `"${toSpec}"`)
                .replaceAll(`'${fromSpec}'`, `'${toSpec}'`);
        }

        if (updatedCode !== originalCode) {
            out[filePath] = { code: updatedCode };
        }
    }

    if (detectedUiPackages.size > 0 && out["/package.json"]) {
        try {
            const pkg = JSON.parse(out["/package.json"].code) as {
                dependencies?: Record<string, string>;
                [key: string]: unknown;
            };
            const deps = { ...(pkg.dependencies ?? {}) };
            let changed = false;
            for (const pkgName of detectedUiPackages) {
                if (!deps[pkgName] && PREWARMED_V2_UI_DEPENDENCIES[pkgName]) {
                    deps[pkgName] = PREWARMED_V2_UI_DEPENDENCIES[pkgName];
                    changed = true;
                }
            }
            if (changed) {
                out["/package.json"] = {
                    code: JSON.stringify({ ...pkg, dependencies: deps }, null, 2),
                };
            }
        } catch {
            // Leave malformed package.json to Babel/JSON repair
        }
    }

    return out;
}
