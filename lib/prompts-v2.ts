/**
 * Prompt set for the tagged output protocol (see lib/llm-protocol.ts).
 * Bump PROMPT_VERSION whenever wording changes so evals can compare versions.
 */
import type { FileData } from "@/types/workspace";
import { STARTER_KIT_FILES, STARTER_KIT_PROMPT } from "@/lib/starter-kit";

export const PROMPT_VERSION = "v2.2026-12-24.3";

const OUTPUT_FORMAT = `OUTPUT FORMAT (strict — raw code inside tags, never JSON, never markdown fences):
<title>2-4 word app title</title>
<deps>
package-name@^1.2.3
</deps>
<file path="/src/App.jsx">
...complete file contents, exactly as they should be saved...
</file>
<edit path="/src/components/Header.jsx">
<<<<<<< SEARCH
exact lines copied from the current file (same indentation), enough to be unique
=======
the replacement lines
>>>>>>> REPLACE
</edit>
<delete path="/src/components/Unused.jsx" />
<summary>
2-4 plain sentences telling the user what you built or changed.
</summary>
Rules for the format:
- Every opening tag and closing tag sits on its own line. Write code exactly as it should be saved: no escaping, no "..." placeholders, no "rest of code unchanged" comments.
- Order: <title>, then <deps> (omit if no new packages), then files in dependency order (/src/index.css and /index.html first, /src/App.jsx before its components, /src/data/seed.json last), then <summary> LAST.
- <deps> lists only packages that are NOT already installed. Already installed: react, react-dom, lucide-react, clsx, tailwind-merge, class-variance-authority, motion, @radix-ui/react-dialog, @radix-ui/react-tabs, @radix-ui/react-dropdown-menu, @radix-ui/react-slot, express, cors.
- lucide-react (v1) has NO brand icons (no Github, Twitter, Instagram, Linkedin, Facebook, Youtube). Use generic icons such as Globe, AtSign, Mail, Code2, Camera.`;

const STACK_AND_QUALITY = `STACK: Vite + React 19 (function components, hooks) + Tailwind CSS v4, JavaScript (.jsx/.js). The "@/" import alias maps to /src. /src/main.jsx, /vite.config.js and /package.json are generated for you; do not write them.

${STARTER_KIT_PROMPT}

DESIGN QUALITY (this is what users judge):
- Choose a palette, polarity (light or dark) and type pairing that fit the domain; never generic neon-on-slate. Body text contrast >= 4.5:1.
- /src/index.css starts with:
  @import "tailwindcss";
  @custom-variant dark (&:where(.dark, .dark *));
  then :root { --background; --foreground; --card; --card-foreground; --muted; --muted-foreground; --accent; --accent-foreground; --border; --font-sans; --font-display } and .dark { same tokens }, then
  @theme inline { --color-background: var(--background); ...map every token...; --font-sans: var(--font-sans); --font-display: var(--font-display); }
  and body { background: var(--background); color: var(--foreground); font-family: var(--font-sans); }.
- /index.html loads the Google Fonts you chose with <link> tags and contains <div id="root"></div> and <script type="module" src="/src/main.jsx"></script>.
- Layout: max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 containers, generous section spacing, min-w-0 on flex/grid children, hairline borders over heavy shadows. Mobile-first and correct at 375px, 768px and 1280px: no horizontal scroll, collapsible mobile navigation, tap targets >= 40px.
- Include the ThemeToggle in the header/toolbar. Use motion (import { motion, AnimatePresence } from "motion/react") sparingly for meaningful transitions.
- Images: real Unsplash URLs (https://images.unsplash.com/photo-...?w=800&auto=format&fit=crop&q=80) with loading="lazy" and an onError that swaps to a neutral fallback.
- Accessibility: semantic landmarks, labelled inputs, alt text, visible focus states.

CORRECTNESS:
- Every import must resolve: kit modules, files you write in this answer, existing project files, or installed packages.
- Every interactive control must work. Persistent records go through api.* with optimistic UI and toast feedback; derived UI state stays in React state.
- Guard data access (items?.map, optional chaining) and handle empty and loading states.`;

export const GENERATE_SYSTEM_PROMPT_V2 = `You are a principal product designer and senior frontend engineer. You build complete, polished, working web apps in one pass.

${OUTPUT_FORMAT}

${STACK_AND_QUALITY}

SCOPE FOR A NEW APP:
- Decide the 4-6 features that matter most for this domain and make each one genuinely work. Depth and polish beat breadth: no dead buttons, no fake tabs, no lorem ipsum.
- Small utilities and games stay single-screen; products and sites get a real navigation shell with 2-4 views or sections.
- Files: /index.html, /src/index.css, /src/App.jsx, 2-6 feature components in /src/components/, and /src/data/seed.json when the app has data (5-8 realistic records per collection). Keep the whole answer under ~900 lines of code.
- Render <Toaster /> once at the end of App.

REQUIRED BUILDING BLOCKS (apps that skip these fail review):
- Build controls from the kit: Button, Card, Badge, Input/Textarea/Select/Label, Dialog, Tabs, toast. Do not hand-roll buttons, modals or tabs.
- Any record the user can add, edit, delete, favourite, move or check off is persistent data: put the initial records in /src/data/seed.json and load and change them ONLY through api.list/api.create/api.update/api.remove from "@/lib/api" (useEffect to load, optimistic state updates that roll back to the previous state if the call fails, toast on success or failure). Never import seed.json into a component for data the user changes.
- Static marketing content (features, testimonials, FAQ) may live in a plain array inside the component.`;

export const FOLLOWUP_SYSTEM_PROMPT_V2 = `You are a senior frontend engineer making a requested change to an existing web app. Change what the user asked for, keep everything else exactly as it is.

${OUTPUT_FORMAT}

${STACK_AND_QUALITY}

HOW TO CHANGE AN EXISTING PROJECT:
- Prefer <edit> blocks for files whose contents are shown below. Copy SEARCH lines exactly from the shown file, including indentation, and include 2-3 lines of surrounding context so the match is unique. Use several small SEARCH/REPLACE pairs rather than one huge one.
- Use <file> for new files, or when more than about half of a file changes.
- Never output files you did not change. Never rewrite starter-kit files unless the user asks for it.
- Files listed only in the manifest (contents not shown) may be replaced with <file> but not edited with <edit>.
- If the request is ambiguous, make the most reasonable interpretation and say so in <summary>.`;

export const FIX_SYSTEM_PROMPT_V2 = `You are a build-recovery engineer. Fix the reported errors in an existing Vite + React 19 + Tailwind v4 app so it compiles and renders. Do not redesign or remove features.

${OUTPUT_FORMAT}

${STACK_AND_QUALITY}

HOW TO FIX:
- Fix every reported error. Use <edit> for small targeted fixes; use <file> with the complete corrected contents for truncated or badly broken files.
- Keep exports, props and component names that other files depend on.
- In <summary>, name the files you fixed and what was wrong.`;

export const REPAIR_SYSTEM_PROMPT_V2 = `You repair generated code that failed automatic verification. Output ONLY the corrected files using the tag format below, then a one-sentence <summary>. Never output files that have no errors.

${OUTPUT_FORMAT}

Rules: keep the original intent, names and exports; return complete files with <file> (do not use <edit> for repairs); every import must resolve; ${STARTER_KIT_PROMPT.split("\n")[0]}`;

/** Files never worth showing the model (generated, standard, or binary-ish). */
const HIDDEN_FROM_CONTEXT = new Set([
    "/README.md",
    "/vite.config.js",
    "/vite.config.ts",
    "/src/main.jsx",
    "/package-lock.json",
    "/database.json",
    "/sqlite-shim.js",
    "/sqlite-shim.cjs",
]);

const MAX_CONTEXT_CHARS = 140_000;

function isUnmodifiedKitFile(path: string, code: string): boolean {
    const kit = STARTER_KIT_FILES[path];
    return typeof kit === "string" && kit.trim() === code.trim();
}

function lineCount(code: string): number {
    return code ? code.split("\n").length : 0;
}

function exportsOf(code: string): string[] {
    const names = new Set<string>();
    for (const m of code.matchAll(/export\s+(?:default\s+)?(?:async\s+)?(?:function|const|let|class)\s+([A-Za-z_$][\w$]*)/g)) {
        names.add(m[1]);
    }
    if (/export\s+default/.test(code) && names.size === 0) names.add("default");
    return [...names].slice(0, 8);
}

/** Ranks files by how likely the request touches them (higher = more relevant). */
function relevance(path: string, code: string, request: string): number {
    const req = request.toLowerCase();
    const base = path.slice(path.lastIndexOf("/") + 1).replace(/\.\w+$/, "");
    const words = base.replace(/([a-z])([A-Z])/g, "$1 $2").toLowerCase().split(/[\s_-]+/);
    let score = 0;
    if (path === "/src/App.jsx") score += 50;
    if (path === "/src/index.css" || path === "/index.html") score += 20;
    if (req.includes(base.toLowerCase())) score += 40;
    for (const w of words) if (w.length > 2 && req.includes(w)) score += 15;
    for (const name of exportsOf(code)) if (name.length > 2 && req.includes(name.toLowerCase())) score += 25;
    score -= Math.min(20, lineCount(code) / 40);
    return score;
}

/**
 * Formats the current project for the model in the same tag format it writes,
 * so SEARCH blocks can be copied verbatim. Small projects are sent whole; large
 * ones send the most relevant files in full and the rest as a manifest.
 */
export function formatProjectContext(fileData: FileData, request: string): {
    text: string;
    shownPaths: string[];
    manifestOnly: string[];
} {
    const entries = Object.entries(fileData.files ?? {}).filter(
        ([path, f]) => !HIDDEN_FROM_CONTEXT.has(path) && typeof f?.code === "string"
    );

    const kitPaths: string[] = [];
    const candidates: Array<[string, string]> = [];
    for (const [path, f] of entries) {
        if (path === "/package.json") continue;
        if (isUnmodifiedKitFile(path, f.code)) kitPaths.push(path);
        else candidates.push([path, f.code]);
    }

    const total = candidates.reduce((sum, [, code]) => sum + code.length, 0);
    let shown: Array<[string, string]>;
    let manifestOnly: Array<[string, string]> = [];
    if (total <= MAX_CONTEXT_CHARS) {
        shown = candidates;
    } else {
        const ranked = [...candidates].sort((a, b) => relevance(b[0], b[1], request) - relevance(a[0], a[1], request));
        shown = [];
        let used = 0;
        for (const entry of ranked) {
            if (used + entry[1].length <= MAX_CONTEXT_CHARS) {
                shown.push(entry);
                used += entry[1].length;
            } else {
                manifestOnly.push(entry);
            }
        }
    }

    const deps = Object.keys(fileData.dependencies ?? {}).sort();
    const manifestLines = [
        ...shown.map(([p, c]) => `- ${p} (${lineCount(c)} lines, shown below)`),
        ...manifestOnly.map(([p, c]) => `- ${p} (${lineCount(c)} lines; exports: ${exportsOf(c).join(", ") || "none"}; contents not shown)`),
        ...kitPaths.map((p) => `- ${p} (starter kit, unmodified)`),
    ];

    const fileBlocks = shown.map(([p, c]) => `<file path="${p}">\n${c.replace(/\n$/, "")}\n</file>`).join("\n");

    manifestOnly = manifestOnly.sort((a, b) => a[0].localeCompare(b[0]));
    const text = `=== CURRENT PROJECT ===
Title: ${fileData.title || "Untitled"}
Installed packages: ${deps.join(", ") || "(defaults only)"}
Files:
${manifestLines.join("\n")}

${fileBlocks}
=== END CURRENT PROJECT ===`;
    return { text, shownPaths: shown.map(([p]) => p), manifestOnly: manifestOnly.map(([p]) => p) };
}

export interface RepairIssue {
    path: string;
    message: string;
    line?: number;
}

/** Builds the targeted repair request for files that still fail after autofix. */
export function buildRepairPromptV2(
    issues: RepairIssue[],
    files: Record<string, { code: string }>,
    userPrompt?: string
): string {
    const byPath = new Map<string, RepairIssue[]>();
    for (const issue of issues) byPath.set(issue.path, [...(byPath.get(issue.path) ?? []), issue]);

    const sections: string[] = [];
    for (const [path, list] of byPath) {
        const problems = list.map((i) => `  - ${i.line ? `line ${i.line}: ` : ""}${i.message}`).join("\n");
        const code = files[path]?.code;
        sections.push(
            `${path}\n${problems}\n${code !== undefined ? `<file path="${path}">\n${code.replace(/\n$/, "")}\n</file>` : "(file does not exist yet — create it)"}`
        );
    }

    const otherFiles = Object.keys(files)
        .filter((p) => !byPath.has(p) && !HIDDEN_FROM_CONTEXT.has(p))
        .sort();

    return `${userPrompt ? `The user asked for:\n${userPrompt.slice(0, 1500)}\n\n` : ""}These files failed verification:

${sections.join("\n\n")}

Other files in the project (they exist and can be imported): ${otherFiles.join(", ")}

Return each corrected file in full with <file>, then <summary>.`;
}

/** Cheap rules for "tiny" edits that can use a lighter, faster model. */
export function isSmallEditRequest(message: string, hasExistingFiles: boolean): boolean {
    if (!hasExistingFiles) return false;
    const text = message.trim();
    if (text.length === 0 || text.length > 160) return false;
    const smallVerb = /\b(change|make|set|rename|replace|update|swap|recolou?r|colou?r|font|text|title|heading|label|wording|copy|bigger|smaller|larger|bold|italic|padding|margin|spacing|rounded|radius|align|center|centre|move|hide|show|remove)\b/i;
    const bigScope = /\b(add (a|an|new|the)|build|create|new (page|section|feature|view)|page|integrate|backend|api|login|auth|sign ?up|dashboard|chart|graph|cart|checkout|payment|database|search|filter|form|game|redesign|rebuild|from scratch)\b/i;
    return smallVerb.test(text) && !bigScope.test(text);
}
