/**
 * Models sometimes re-write starter-kit files instead of importing them. That
 * wastes output tokens and replaces tested code. For a new app, this restores
 * the kit version of such a file — but only when every file that imports it
 * provably works with the kit's API (export names, JSX props, variant values,
 * api methods). Anything it cannot prove compatible is left as the model wrote it.
 */
import { STARTER_KIT_FILES } from "@/lib/starter-kit";
import { resolveWorkspaceImport } from "@/lib/autofix";

type PropRule = { passThrough: true; enums?: Record<string, string[]> } | { props: string[] };

interface KitContract {
    hasDefault: boolean;
    /** Exported names that are not components (functions, hooks, objects). */
    values?: string[];
    components?: Record<string, PropRule>;
    /** For an exported object such as `api`: the methods callers may use. */
    objectMethods?: Record<string, string[]>;
}

const BUTTON_VARIANTS = ["default", "primary", "secondary", "outline", "ghost", "destructive", "link"];
const BUTTON_SIZES = ["xs", "sm", "md", "default", "lg", "icon"];
const BADGE_VARIANTS = ["default", "secondary", "outline", "success", "warning", "danger", "destructive", "info"];
const RADIX_CONTENT_PROPS = [
    "className", "style", "id", "children", "onEscapeKeyDown", "onPointerDownOutside",
    "onInteractOutside", "onOpenAutoFocus", "onCloseAutoFocus", "forceMount",
];

const CONTRACTS: Record<string, KitContract> = {
    "/src/lib/utils.js": { hasDefault: false, values: ["cn", "formatCurrency", "formatDate"] },
    "/src/lib/api.js": {
        hasDefault: true,
        values: ["api"],
        objectMethods: { api: ["list", "get", "create", "update", "remove"] },
    },
    "/src/components/ui/button.jsx": {
        hasDefault: true,
        components: { Button: { passThrough: true, enums: { variant: BUTTON_VARIANTS, size: BUTTON_SIZES } } },
    },
    "/src/components/ui/card.jsx": {
        hasDefault: true,
        components: Object.fromEntries(
            ["Card", "CardHeader", "CardTitle", "CardDescription", "CardContent", "CardFooter"].map((n) => [n, { passThrough: true }])
        ),
    },
    "/src/components/ui/badge.jsx": {
        hasDefault: true,
        components: { Badge: { passThrough: true, enums: { variant: BADGE_VARIANTS } } },
    },
    "/src/components/ui/input.jsx": {
        hasDefault: true,
        components: Object.fromEntries(["Input", "Textarea", "Select", "Label"].map((n) => [n, { passThrough: true }])),
    },
    "/src/components/ui/dialog.jsx": {
        hasDefault: true,
        components: {
            Dialog: { props: ["open", "onOpenChange", "defaultOpen", "modal", "children"] },
            DialogTrigger: { passThrough: true },
            DialogClose: { passThrough: true },
            DialogContent: { props: ["title", "description", ...RADIX_CONTENT_PROPS] },
            DialogHeader: { passThrough: true },
            DialogTitle: { passThrough: true },
            DialogDescription: { passThrough: true },
            DialogFooter: { passThrough: true },
        },
    },
    "/src/components/ui/tabs.jsx": {
        hasDefault: true,
        components: {
            Tabs: { props: ["value", "defaultValue", "onValueChange", "className", "orientation", "dir", "activationMode", "children", "style", "id"] },
            TabsList: { passThrough: true },
            TabsTrigger: { passThrough: true },
            TabsContent: { passThrough: true },
        },
    },
    "/src/components/ui/toast.jsx": {
        hasDefault: true,
        values: ["toast"],
        components: { Toaster: { props: [] } },
        objectMethods: { toast: ["success", "error", "info", "dismiss"] },
    },
    "/src/components/ui/theme-toggle.jsx": {
        hasDefault: true,
        values: ["useTheme"],
        components: { ThemeToggle: { props: ["className", "defaultTheme"] } },
    },
    "/src/components/ui/photo.jsx": {
        hasDefault: true,
        components: { Photo: { passThrough: true } },
    },
    "/src/lib/router.jsx": {
        hasDefault: false,
        values: ["useRoute", "navigate"],
        components: { Link: { passThrough: true } },
    },
};

interface ImportUse {
    importer: string;
    defaultLocal?: string;
    named: Array<{ imported: string; local: string }>;
    namespace?: string;
}

function importsOf(path: string, code: string, paths: Set<string>, target: string): ImportUse[] {
    const uses: ImportUse[] = [];
    for (const m of code.matchAll(/import\s{1,20}([^\s'";][^'";]{0,3000}?)\s{1,20}from\s{1,20}['"]([^'"]+)['"]/g)) {
        if (resolveWorkspaceImport(path, m[2], paths) !== target) continue;
        const clause = m[1].trim();
        const use: ImportUse = { importer: path, named: [] };
        const ns = clause.match(/\*\s+as\s+([\w$]+)/);
        if (ns) use.namespace = ns[1];
        const named = clause.match(/\{([^}]*)\}/);
        if (named) {
            for (const spec of named[1].split(",").map((s) => s.trim()).filter(Boolean)) {
                const [imported, local] = spec.split(/\s+as\s+/).map((s) => s.trim());
                use.named.push({ imported, local: local || imported });
            }
        }
        const def = clause.replace(/\{[^}]*\}/, "").replace(/\*\s+as\s+[\w$]+/, "").split(",")[0]?.trim();
        if (def) use.defaultLocal = def;
        uses.push(use);
    }
    return uses;
}

/** Returns the attribute text of every opening JSX tag `<Name ...>` (brace and string aware). */
export function jsxOpeningTags(code: string, name: string): string[] {
    const tags: string[] = [];
    const re = new RegExp(`<${name.replace(/[$]/g, "\\$")}(?=[\\s/>])`, "g");
    for (const m of code.matchAll(re)) {
        let i = (m.index ?? 0) + m[0].length;
        let depth = 0;
        let quote: string | null = null;
        const start = i;
        for (; i < code.length; i++) {
            const ch = code[i];
            if (quote) {
                if (ch === "\\") i++;
                else if (ch === quote) quote = null;
                continue;
            }
            if (ch === '"' || ch === "'" || ch === "`") quote = ch;
            else if (ch === "{") depth++;
            else if (ch === "}") depth--;
            else if (ch === ">" && depth === 0) break;
        }
        tags.push(code.slice(start, i).replace(/\/$/, ""));
    }
    return tags;
}

/** Attribute names plus literal string values; `spread` is true when `{...x}` is present. */
export function parseJsxAttributes(attrText: string): { names: Map<string, string | null>; spread: boolean } {
    const names = new Map<string, string | null>();
    let spread = false;
    let flat = "";
    let depth = 0;
    for (let i = 0; i < attrText.length; i++) {
        const ch = attrText[i];
        if (ch === "{") {
            if (depth === 0 && attrText.slice(i + 1).trimStart().startsWith("...")) spread = true;
            depth++;
            if (depth === 1) flat += "{}";
            continue;
        }
        if (ch === "}") {
            depth--;
            continue;
        }
        if (depth === 0) flat += ch;
    }
    for (const m of flat.matchAll(/([A-Za-z_][\w:.-]*)(?:\s*=\s*(?:"([^"]*)"|'([^']*)'|\{\}))?/g)) {
        names.set(m[1], m[2] ?? m[3] ?? null);
    }
    return { names, spread };
}

function componentCompatible(code: string, local: string, rule: PropRule): boolean {
    for (const tag of jsxOpeningTags(code, local)) {
        const { names, spread } = parseJsxAttributes(tag);
        if ("props" in rule) {
            if (spread) return false;
            for (const attr of names.keys()) {
                if (attr === "key" || attr === "ref" || attr.startsWith("aria-") || attr.startsWith("data-")) continue;
                if (!rule.props.includes(attr)) return false;
            }
        } else if (rule.enums) {
            for (const [attr, allowed] of Object.entries(rule.enums)) {
                const value = names.get(attr);
                if (typeof value === "string" && !allowed.includes(value)) return false;
            }
        }
    }
    return true;
}

function methodsCompatible(code: string, local: string, allowed: string[]): boolean {
    for (const m of code.matchAll(new RegExp(`(?<![\\w$.])${local.replace(/[$]/g, "\\$")}\\.([A-Za-z_$][\\w$]*)`, "g"))) {
        if (!allowed.includes(m[1])) return false;
    }
    return true;
}

function isImportCompatible(use: ImportUse, code: string, contract: KitContract): boolean {
    if (use.namespace) return false;
    const exportable = new Set([...(contract.values ?? []), ...Object.keys(contract.components ?? {})]);
    if (use.defaultLocal && !contract.hasDefault) return false;
    for (const { imported, local } of use.named) {
        if (!exportable.has(imported)) return false;
        const rule = contract.components?.[imported];
        if (rule && !componentCompatible(code, local, rule)) return false;
        const methods = contract.objectMethods?.[imported];
        if (methods && !methodsCompatible(code, local, methods)) return false;
    }
    if (use.defaultLocal) {
        // The kit's default export is the file's main component or object.
        const main = Object.keys(contract.components ?? {})[0] ?? contract.values?.[0];
        const rule = main ? contract.components?.[main] : undefined;
        if (rule && !componentCompatible(code, use.defaultLocal, rule)) return false;
        const methods = main ? contract.objectMethods?.[main] : undefined;
        if (methods && !methodsCompatible(code, use.defaultLocal, methods)) return false;
    }
    return true;
}

/**
 * Replaces model-written copies of kit files with the kit version wherever all
 * importers are compatible. Returns which paths were restored and which kept.
 */
export function restoreStarterKitFiles(files: Record<string, { code: string }>): {
    files: Record<string, { code: string }>;
    restored: string[];
    kept: string[];
} {
    const out = { ...files };
    const restored: string[] = [];
    const kept: string[] = [];
    const paths = new Set(Object.keys(files));

    for (const [kitPath, contract] of Object.entries(CONTRACTS)) {
        const current = files[kitPath]?.code;
        const kitCode = STARTER_KIT_FILES[kitPath];
        if (current === undefined || !kitCode || current.trim() === kitCode.trim()) continue;

        let compatible = true;
        for (const [path, file] of Object.entries(files)) {
            if (path === kitPath || !/\.(jsx?|tsx?)$/.test(path)) continue;
            for (const use of importsOf(path, file.code ?? "", paths, kitPath)) {
                if (!isImportCompatible(use, file.code ?? "", contract)) {
                    compatible = false;
                    break;
                }
            }
            if (!compatible) break;
        }
        if (compatible) {
            out[kitPath] = { code: kitCode };
            restored.push(kitPath);
        } else {
            kept.push(kitPath);
        }
    }
    return { files: out, restored, kept };
}
