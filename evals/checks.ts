/** Deterministic quality checks on a generated project. Pure functions, no network. */
import { validateProjectSyntax, isEmergencyFallbackAppStub } from "@/lib/ai-json-parser";

export interface CheckResult {
    id: string;
    pass: boolean;
    detail?: string;
}

const UI_PATH = /^\/src\/.*\.(jsx|tsx)$/;

export function runDeterministicChecks(
    files: Record<string, { code: string }>,
    opts: { expectsData: boolean; mustMention: string[] }
): CheckResult[] {
    const results: CheckResult[] = [];
    const add = (id: string, pass: boolean, detail?: string) => results.push({ id, pass, ...(detail ? { detail } : {}) });

    const app = files["/src/App.jsx"]?.code ?? "";
    add("app_present", app.trim().length > 100 && !isEmergencyFallbackAppStub(app), `${app.length} chars`);

    const syntax = validateProjectSyntax(files);
    add("compiles_ast", syntax.length === 0, syntax.slice(0, 3).map((e) => `${e.path}: ${e.message}`).join(" | "));

    const css = files["/src/index.css"]?.code ?? "";
    add("tailwind_v4_import", /@import\s+["']tailwindcss["']/.test(css));
    add("light_and_dark_tokens", /:root\s*\{[^}]*--background/.test(css) && /\.dark\s*\{[^}]*--background/.test(css));
    add("theme_inline_mapping", /@theme(\s+inline)?\s*\{[^}]*--color-background/.test(css));

    const ui = Object.entries(files).filter(([p]) => UI_PATH.test(p) && !p.startsWith("/src/components/ui/"));
    const uiCode = ui.map(([, f]) => f.code).join("\n");
    add("uses_theme_toggle", /ThemeToggle/.test(uiCode));
    add("uses_starter_kit", /from\s+["'](?:@\/|(?:\.\.?\/)+)components\/ui\/|from\s+["'](?:\.\.?\/)*ui\//.test(uiCode));

    const breakpoints = new Set(uiCode.match(/\b(sm|md|lg|xl):/g) ?? []);
    add("responsive_breakpoints", breakpoints.size >= 2, [...breakpoints].join(" "));

    const hardHex = (uiCode.match(/#[0-9a-fA-F]{6}\b/g) ?? []).length;
    add("few_hardcoded_colors", hardHex <= 12, `${hardHex} hex colors in components`);

    const lower = uiCode.toLowerCase();
    const missingWords = opts.mustMention.filter((w) => !lower.includes(w.toLowerCase()));
    add("on_topic", missingWords.length === 0, missingWords.length ? `missing: ${missingWords.join(", ")}` : undefined);

    if (opts.expectsData) {
        let collections = 0;
        try {
            const seed = JSON.parse(files["/src/data/seed.json"]?.code ?? "{}") as Record<string, unknown>;
            collections = Object.values(seed).filter((v) => Array.isArray(v) && v.length > 0).length;
        } catch {
            collections = -1;
        }
        add("seed_data", collections > 0, collections < 0 ? "seed.json is not valid JSON" : `${collections} collections`);
        add("uses_api_client", /from\s+["'](?:@\/|(?:\.\.?\/)+)lib\/api(?:\.js)?["']/.test(uiCode));
    }

    // Looks that make an app seem machine-made (the NEVER list in lib/prompts-v2.ts).
    const refused: string[] = [];
    if (/<Sparkles\b/.test(uiCode)) refused.push("Sparkles icon");
    if (/\bbg-clip-text\b/.test(uiCode)) refused.push("gradient text");
    if (/\bblur-(?:2xl|3xl)\b/.test(uiCode)) refused.push("blurred blobs");
    if (/>\s*[A-Z][A-Z0-9]*_[A-Z0-9_]+\s*</.test(uiCode)) refused.push("CODE_STYLE labels");
    const spacedCaps = (uiCode.match(/className=["'{`][^"'`]*\buppercase\b[^"'`]*\btracking-wid/g) ?? []).length;
    if (spacedCaps > 6) refused.push(`${spacedCaps} letter-spaced captions`);
    add("no_machine_made_looks", refused.length === 0, refused.join(", ") || undefined);

    const totalLines = ui.reduce((n, [, f]) => n + f.code.split("\n").length, 0);
    add("reasonable_size", totalLines >= 120 && totalLines <= 2500, `${ui.length} files, ${totalLines} lines`);
    add("no_placeholder_text", !/lorem ipsum|TODO:|\/\/ \.\.\. ?rest/i.test(uiCode));
    return results;
}

export function scoreChecks(results: CheckResult[]): number {
    return results.length ? Math.round((results.filter((r) => r.pass).length / results.length) * 100) : 0;
}
