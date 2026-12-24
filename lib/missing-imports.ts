/**
 * Finds components and kit helpers that a file uses but never imports or declares.
 * Such a file compiles, then crashes the whole app with "X is not defined".
 */
import * as babelParser from "@babel/parser";
import lucideData from "@/lib/data/lucide-icon-names.json";

const LUCIDE = new Set<string>((lucideData as { names: string[] }).names);

const KIT_EXPORTS: Record<string, string[]> = {
    "/src/lib/utils.js": ["cn", "formatCurrency", "formatDate"],
    "/src/lib/api.js": ["api"],
    "/src/lib/router.jsx": ["Link", "useRoute", "navigate"],
    "/src/components/ui/button.jsx": ["Button"],
    "/src/components/ui/card.jsx": ["Card", "CardHeader", "CardTitle", "CardDescription", "CardContent", "CardFooter"],
    "/src/components/ui/badge.jsx": ["Badge"],
    "/src/components/ui/input.jsx": ["Input", "Textarea", "Select", "Label"],
    "/src/components/ui/dialog.jsx": [
        "Dialog", "DialogTrigger", "DialogClose", "DialogContent", "DialogHeader", "DialogTitle", "DialogDescription", "DialogFooter",
    ],
    "/src/components/ui/tabs.jsx": ["Tabs", "TabsList", "TabsTrigger", "TabsContent"],
    "/src/components/ui/toast.jsx": ["toast", "Toaster"],
    "/src/components/ui/theme-toggle.jsx": ["ThemeToggle", "useTheme"],
    "/src/components/ui/photo.jsx": ["Photo"],
};
const KIT_HOME = new Map(Object.entries(KIT_EXPORTS).flatMap(([path, names]) => names.map((name) => [name, path] as const)));

interface AstNode {
    type: string;
    [key: string]: unknown;
}
const isNode = (value: unknown): value is AstNode =>
    typeof value === "object" && value !== null && typeof (value as AstNode).type === "string";

/** Every name a pattern such as `{ a, b: [c] = [] }` declares. */
function namesIn(pattern: unknown, into: Set<string>): void {
    if (Array.isArray(pattern)) return pattern.forEach((item) => namesIn(item, into));
    if (!isNode(pattern)) return;
    if (pattern.type === "Identifier") into.add(pattern.name as string);
    else if (pattern.type === "ObjectPattern") namesIn(pattern.properties, into);
    else if (pattern.type === "ObjectProperty") namesIn(pattern.value, into);
    else if (pattern.type === "ArrayPattern") namesIn(pattern.elements, into);
    else if (pattern.type === "RestElement") namesIn(pattern.argument, into);
    else if (pattern.type === "AssignmentPattern") namesIn(pattern.left, into);
}

/** Names used without a declaration anywhere in the file. Scopes are ignored, so it never over-reports. */
export function findUndeclaredNames(code: string): string[] {
    let ast: unknown;
    try {
        ast = babelParser.parse(code, { sourceType: "module", plugins: ["jsx", "typescript"] });
    } catch {
        return []; // Reported by the syntax check.
    }
    const declared = new Set<string>();
    const used = new Set<string>();
    const visit = (value: unknown): void => {
        if (Array.isArray(value)) return value.forEach(visit);
        if (!isNode(value)) return;
        const node = value;
        if (node.type.startsWith("Import") && isNode(node.local)) declared.add(node.local.name as string);
        if (node.type === "VariableDeclarator" || /^(Function|Class)/.test(node.type)) namesIn(node.id, declared);
        if ("params" in node) namesIn(node.params, declared);
        if (node.type === "CatchClause") namesIn(node.param, declared);
        if (node.type === "JSXOpeningElement") {
            let name = node.name as AstNode;
            const isMember = name.type === "JSXMemberExpression";
            while (name.type === "JSXMemberExpression") name = name.object as AstNode;
            const text = name.name;
            if (name.type === "JSXIdentifier" && typeof text === "string" && (isMember || /^[A-Z]/.test(text))) used.add(text);
        }
        if (node.type === "CallExpression" && isNode(node.callee)) {
            let callee = node.callee;
            while (callee.type === "MemberExpression" && isNode(callee.object)) callee = callee.object;
            if (callee.type === "Identifier" && KIT_HOME.has(callee.name as string)) used.add(callee.name as string);
        }
        for (const [key, child] of Object.entries(node)) {
            if (key !== "loc" && typeof child === "object") visit(child);
        }
    };
    visit((ast as { program: unknown }).program);
    return [...used].filter((name) => !declared.has(name));
}

function relativeImport(from: string, to: string): string {
    const source = from.split("/").slice(1, -1);
    const target = to.split("/").slice(1);
    let shared = 0;
    while (shared < source.length && shared < target.length - 1 && source[shared] === target[shared]) shared++;
    const up = source.length - shared;
    return `${up === 0 ? "./" : "../".repeat(up)}${target.slice(shared).join("/")}`;
}

/** Adds imports for names that can only mean one thing: a project component, a kit export or an icon. */
export function fixMissingImports(
    path: string,
    code: string,
    files: Record<string, { code: string }>
): { code: string; added: string[]; unresolved: string[] } {
    const lines: string[] = [];
    const added: string[] = [];
    const unresolved: string[] = [];
    for (const name of findUndeclaredNames(code)) {
        const own = Object.keys(files).find(
            (p) => p !== path && p.startsWith("/src/") && new RegExp(`/${name}\\.(jsx|tsx)$`).test(p)
        );
        const kitPath = KIT_HOME.get(name);
        if (own) {
            const isDefault = /export\s+default/.test(files[own].code);
            lines.push(`import ${isDefault ? name : `{ ${name} }`} from "${relativeImport(path, own)}";`);
        } else if (kitPath && files[kitPath]) {
            lines.push(`import { ${name} } from "${relativeImport(path, kitPath)}";`);
        } else if (LUCIDE.has(name)) {
            lines.push(`import { ${name} } from "lucide-react";`);
        } else {
            unresolved.push(name);
            continue;
        }
        added.push(name);
    }
    return { code: lines.length > 0 ? `${lines.join("\n")}\n${code}` : code, added, unresolved };
}
