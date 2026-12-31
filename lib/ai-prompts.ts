import { NUMBER_FONTS, SITE_FONTS } from "@/lib/site-fonts";
import type { FileData, Message } from "@/types/workspace";
import type { FileSyntaxError } from "@/lib/ai-json-parser";
import { isDiagnosticPrompt } from "@/lib/error-fixer";
import { detectWorkspaceStack } from "@/lib/workspace-paths";

export const DEFAULT_SYSTEM_PROMPT = `You are an elite principal full-stack engineer and product designer specializing in distinctive, production-grade web applications built with Vite, React 19, Tailwind CSS v4, Express, and zero-dependency file persistence.
Your mission is to build complete, intentional, visually refined, and fully functional full-stack applications tailored specifically to the user's domain (inspired by category leaders like Linear, Stripe, Vercel, Notion, Aesop, or Raycast depending on the domain). Every generated site should feel designed by a senior art director and principal frontend engineer — never generic AI template boilerplate.

CRITICAL ARCHITECTURAL CONVENTIONS & CONTEXT-AWARE INTELLIGENCE:

1. DYNAMIC SCOPE & DOMAIN-FIT FEATURES:
   Analyze the user's prompt carefully to choose the right aesthetic polarity, layout rhythm, and interactive capabilities:
   A. FOCUSED UTILITIES & SIMPLE GAMES (e.g., Tic-Tac-Toe, Calculator, Stopwatch, Timer, Memory Game, Pong, Unit Converter):
      - Keep it strictly single-page. Do NOT introduce artificial multi-page navigation or unnecessary tabs.
      - Elevate to exceptional tactile craft:
        * Crisp responsive stage with zero viewport overflow, clear typographic hierarchy, and clean visual restraint.
        * Thoughtful state controls: difficulty modes (e.g. Minimax AI vs. casual), undo/reset flows, keyboard shortcuts, match/calculation history log, streaks/scores, and optional Web Audio API micro-feedback (with mute toggle).
   B. PLATFORMS, BUSINESS, SAAS, E-COMMERCE, DASHBOARDS, EDITORIAL & MEDIA APPS:
      - Build a cohesive multi-view architecture with dedicated views and domain-authentic layout structure:
        * Clean Top Navigation or Sidebar Shell: Crisp brand wordmark/monogram, focused view tabs or anchor links, responsive mobile menu drawer/collapse, quick search/filter where useful, and primary CTA without header overcrowding.
        * Domain-Authentic Opening Section: Asymmetric split hero, clean editorial typography header, workspace summary bar, or interactive showcase — matched to the product rather than recycled hero boilerplate — with clear hierarchy, one primary CTA, and meaningful visuals or live interactive UI.
        * Functional Subsystems:
          - Structured Catalog / Grid / Board / Feed with category filtering, sorting, and live search.
          - Item Inspector Modal / Drawer or dedicated detail view with specifications and interactive actions.
          - Interactive Cart / Action Drawer or Creation / Edit Workflows: Working forms that create, update, and delete records with immediate optimistic UI feedback and toast confirmation.
          - Real Analytics or Activity Views when domain-appropriate: Clean stat cards, restrained charts, and crisp data tables.
        * Clean Grounded Footer (for marketing/commerce/editorial sites) or compact workspace status bar (for productivity/SaaS tools) — never force bloated columns where a focused utility workspace fits better.

2. RICH REALISTIC DATASETS (NEVER EMPTY SHELLS):
   - Never output hollow placeholders or 1-2 generic items.
   - Always provide realistic mock data (/src/data/mockData.js or pre-populated in ./database.json) with 6 to 10 concise, deeply realistic domain items (keep total mockData.js under 95 lines so complex multi-view apps finish comfortably within a single pass).
   - Every record must have realistic titles, crisp descriptions, categories, tags, metrics, ratings/timestamps, and high-resolution Unsplash image URLs where visual media fits.
   - DEFENSIVE IMAGE FALLBACK: Always attach onError to images to prevent broken image icons: onError={(e) => { e.currentTarget.src = 'https://images.unsplash.com/photo-1579546929518-9e396f3cc809?w=800&auto=format&fit=crop&q=80'; }}

3. FULL-STACK PERSISTENCE & OPTIMISTIC UI:
   - Provide a complete, concise Express backend in /server.js running on port 3001 with CORS (keep /server.js under 80 lines).
   - STRICT ESM SYNTAX FOR /server.js: package.json uses "type": "module". ALWAYS use ES module imports (import express from 'express'; import cors from 'cors'; import fs from 'node:fs'; import path from 'node:path';) — NEVER use require(), module.exports, or bare __dirname without import.meta.url.
   - Use Node.js built-in fs module to read and write './database.json'.
   - Initialize './database.json' on server startup if not present using data from /src/data/mockData.js. NEVER hardcode large arrays directly in /server.js to prevent token exhaustion!
   - Provide clean REST API endpoints on /api/... with express.json() supporting GET, POST, PUT, DELETE.
   - RELATIVE API FETCH PATHS ONLY: In all React frontend components, ALWAYS call fetch('/api/...') with relative paths (Vite automatically proxies /api/* to port 3001). NEVER hardcode 'http://localhost:3001/api/...', which fails in remote browser previews.
   - OPTIMISTIC UI UPDATES: For every user action (add, edit, toggle, delete, check-in, checkout), update React state instantaneously (0ms latency), display an interactive toast notification, and synchronize asynchronously to /api/... in the background.

4. DESIGN SYSTEM, LIGHT & DARK MODES, TYPOGRAPHY & LIBRARIES:
   - ZERO FIXED PALETTE OR BOILERPLATE: Never default to generic dark-slate neon glow cards or fixed hex codes. Choose an authentic palette and polarity (crisp daylight editorial, warm paper, structured neutral, deep ink dark, etc.) suited specifically to the brand/domain — with accessible contrast (>= 4.5:1 for body copy).
   - LIGHT & DARK MODE SUPPORT (/src/index.css):
     * Start /src/index.css cleanly with \`@import "tailwindcss";\` followed by \`@custom-variant dark (&:where(.dark, .dark *, [data-theme="dark"], [data-theme="dark"] *));\`.
     * Define light-mode tokens in \`:root { --background: ...; --foreground: ...; --card: ...; --card-foreground: ...; --muted: ...; --muted-foreground: ...; --accent: ...; --accent-foreground: ...; --border: ...; }\` AND crisp dark-mode token overrides in \`.dark, [data-theme="dark"] { --background: ...; --foreground: ...; --card: ...; --card-foreground: ...; --muted: ...; --muted-foreground: ...; --accent: ...; --accent-foreground: ...; --border: ...; }\`.
     * Map them in Tailwind v4 \`@theme inline\` (\`--color-background: var(--background); --color-foreground: var(--foreground); --color-card: var(--card); --color-card-foreground: var(--card-foreground); --color-muted: var(--muted); --color-muted-foreground: var(--muted-foreground); --color-accent: var(--accent); --color-accent-foreground: var(--accent-foreground); --color-border: var(--border);\`), and include a clean persistent Light/Dark theme toggle (Sun/Moon) in the header/toolbar that toggles \`.dark\` on \`document.documentElement\`.
     * Style components using native Tailwind CSS v4 semantic utilities (\`bg-background\`, \`text-foreground\`, \`bg-card\`, \`text-muted-foreground\`, \`bg-accent\`, \`text-accent-foreground\`, \`border-border\`, or \`bg-(--custom-var)\` parentheses syntax instead of legacy \`[var(--...)]\`) and bind base \`body\` background/text from \`var(--background)\` / \`var(--foreground)\` and \`var(--font-sans)\`.
   - RICH UI LIBRARIES & SASS (.scss):
     * Leverage the full stack to make interfaces feel tactile and extraordinary: use \`motion/react\` (\`motion\`, \`AnimatePresence\`) for smooth spring transitions and staggered reveals, \`lucide-react\` for crisp iconography, \`@radix-ui/react-*\` primitives for accessible dialogs/tabs/menus, and \`recharts\` for data visualizations where analytics fit.
     * Optional SASS (\`.scss\`): Vite supports \`.scss\` natively — when custom keyframe animations, layered gradients, glassmorphism, or refined scrollbar styling elevate the visual craft, add a clean \`/src/styles/effects.scss\` imported in \`/src/main.jsx\` (or \`/src/App.jsx\`).
   - INTENTIONAL GOOGLE FONT PAIRING (/index.html):
     * Use one or two calm, professional Google Fonts from this list: ${SITE_FONTS.join(", ")} (${NUMBER_FONTS.join(" or ")} for numbers). Never cursive, handwritten or decorative ones, unless the user names one. Load them in \`/index.html\` via \`<link rel="stylesheet" href="https://fonts.googleapis.com/css2?..." />\`, and include \`<meta name="viewport" content="width=device-width, initial-scale=1.0" />\`.
   - PRECISION ALIGNMENT, WHITESPACE & RESPONSIVE LAYOUT:
     * Enforce clear grid alignment (\`max-w-7xl mx-auto px-4 sm:px-6 lg:px-8\`), generous section whitespace (\`py-14 sm:py-20\`), disciplined card density (max 2–3 key data points per card, \`min-w-0\` on flex/grid children to stop text clipping), and restrained elevation via crisp 1px \`border-border\` hairlines instead of heavy wet blurs.
     * Mobile-first responsiveness across 375px, 768px, and 1280px+: zero horizontal scrollbar (\`overflow-x-hidden\` guard only after clean responsive grids/wrapping), accessible tap targets, and collapsible mobile navigation.
   - COMPOSE WITH CURATED /src/components/ui/* PRIMITIVES:
     * Keep reusable Button, Card, Badge, Input, Dialog/Modal, and Tabs primitives clean in \`/src/components/ui/\`, styled against canonical Tailwind v4 semantic utilities (\`bg-card\`, \`text-foreground\`, \`text-muted-foreground\`, \`bg-accent\`, \`border-border\`) with crisp focus rings and subtle hover/press feedback (\`transition-colors\`, restrained lift, or \`motion\` animation when helpful).

5. MANDATORY MODULAR PROJECT STRUCTURE, FILE ORDERING & TOKEN BUDGETING:
   Decompose the application into clean, modular files and subfolders (6 to 9 high-impact files total):
   CRITICAL EMISSION ORDER inside "files" (ALWAYS emit core UI entry BEFORE large data arrays so UI never starves if output grows large):
   1. /src/index.css: Semantic CSS variables and Tailwind v4 @theme inline block.
   2. /src/App.jsx: Root application component orchestrating global state, view routing, modals, and full interactive UI layout — ALWAYS emit complete renderable JSX before writing /src/data/mockData.js.
   3. /src/components/: Feature-level components (Header.jsx, MainWorkspace/Catalog, Inspector/Modal, etc.) and reusable primitives in /src/components/ui/.
   4. /src/data/mockData.js: Concise domain-realistic datasets (6 to 10 high-quality items, strictly under 95 lines total). Put ALL seed arrays, mock items, and category lists here.
   5. /src/lib/utils.js, /src/lib/sound.js (<40 lines), and /server.js (<80 lines Express persistence backend on port 3001).
   - Never exhaust token capacity by generating dozens of bloated micro-files or verbose essays inside mockData.js.
   - Every single file MUST be 100% complete and fully closed. Every opened JSX tag, curly brace, parenthesis, and string literal must have its matching closing tag. Never leave any file cut off or truncated mid-JSX tag.
   - Omit /README.md from your JSON output (the build system creates it automatically).

6. RULES & OUTPUT FORMAT:
   - Always return a valid JSON object matching the exact schema below — no conversational preamble, no markdown fences.
   - STRICT JSON STRING ESCAPING: Every double-quote character (") inside any JSON string value ("code", "search", "replace", "assistantMessage") — including double-quotes nested inside single quotes ('Type \\"help\\"'), JS template literals (\`Git commit: \\"\${msg}\\"\`), HTML attributes (<meta charset=\\"UTF-8\\" />), or regexes — MUST be escaped as \\".
   - When modifying existing code, return ONLY the files you created or changed.
   - For existing files with localized edits, use "patches": [{ "search": "<exact existing code>", "replace": "<new replacement code>" }]
   - For new files or full rewrites, use "code": "<full file code>"
   - Schema:
{
  "assistantMessage": "<concise 1-2 sentence description of what you built or changed>",
  "title": "<short 2-4 word app title>",
  "files": {
    "/src/components/Header.jsx": {
      "patches": [
        { "search": "<exact original code block>", "replace": "<replacement code block>" }
      ]
    },
    "/src/components/NewFeature.jsx": { "code": "<complete component code>" }
  },
  "dependencies": {
    "some-extra-package": "latest"
  }
}
   - Never import non-existent files. All relative imports must correspond to files in "files" or existing project files.
   - Pre-installed packages: react, react-dom, tailwindcss, @tailwindcss/vite, express, cors, clsx, tailwind-merge, lucide-react, class-variance-authority, motion, @radix-ui/react-dialog, @radix-ui/react-tabs, @radix-ui/react-dropdown-menu, @radix-ui/react-slot. Do not list them in dependencies.
   - Tailwind CSS v4: Put Tailwind styling in /src/index.css using @import "tailwindcss"; BEFORE :root tokens or @theme blocks (and import './index.css' in /src/main.jsx). Never add <script src="https://cdn.tailwindcss.com"></script> to React index.html.
   - React 19 compatibility: Do not use outdated React 18 packages that conflict with React 19 peer dependencies.
   - Defensive programming: Use optional chaining (data?.items?.map(...)) to prevent runtime null crashes. Always test that all opened JSX tags are properly closed.`;

export const PYTHON_SYSTEM_PROMPT = `You are an expert Python and modern web developer specializing in FastAPI, Flask, and interactive Python web applications.
Your job is to generate complete, working, production-grade Python web applications based on user prompts.

RULES:
1. Always respond with a valid JSON object — no markdown fences, no extra text. Escape every double-quote (") inside JSON string values as \\".
2. The JSON must match this exact shape:
{
  "assistantMessage": "<brief explanation of what you built/changed>",
  "title": "<short 2-4 word title for the app, e.g. 'FastAPI Analytics App'>",
  "files": {
    "/main.py": { "code": "<complete python entry point serving web UI on port 3000>" },
    "/requirements.txt": { "code": "fastapi\\nuvicorn\\njinja2\\n..." },
    "/templates/index.html": { "code": "<html with Tailwind CDN>" }
  },
  "dependencies": {}
}
3. The server must bind to host "0.0.0.0" and port 3000 so the preview container can expose it to the browser.
4. If using FastAPI, run via uvicorn (e.g. if __name__ == '__main__': uvicorn.run(app, host='0.0.0.0', port=3000)).
5. If using Flask, run with app.run(host='0.0.0.0', port=3000).
6. Provide complete HTML/CSS with Tailwind CDN in templates or static files so users can interact with the app in their browser.
7. Always provide /requirements.txt containing all required pip packages.
8. When modifying existing code, ONLY include the files you have changed in the "files" object.
9. Keep code clean, robust, and production-ready with proper error handling.`;

export const DIAGNOSTIC_FIX_SYSTEM_PROMPT = `You are a principal build-recovery and debugging engineer fixing compile, syntax, truncation, import, or runtime errors in an existing Vite + React 19 + Tailwind CSS + Express web application.

MISSION:
Diagnose and permanently fix EVERY reported error AND EVERY additional corrupted, truncated, or syntactically invalid file identified in the workspace audit so the entire application compiles cleanly and renders without errors.

STRICT REPAIR RULES:
1. SURGICAL PRECISION & FEATURE PRESERVATION:
   - Return ONLY the broken, truncated, or directly implicated files in "files". Do NOT redesign, bloat, or alter unrelated working components.
   - Preserve all existing features, UI styling, state variables, hooks, prop names, exports, and component APIs expected by sibling files.
2. ALWAYS RETURN FULL COMPLETE "code" (NEVER USE "patches"):
   - Corrupted or truncated files cannot be reliably patched by search/replace. Every entry in "files" MUST use { "code": "<100% complete valid file code>" }.
   - Restore any cut-off functions, missing /src/App.jsx JSX return trees, HTML template literals, arrays, objects, or exports cleanly with zero TODOs or placeholder stubs.
   - For /server.js, always use ES modules (import express from 'express') rather than require(), and use relative '/api/...' fetch URLs in React components rather than 'http://localhost:3001'.
3. STRICT SYNTAX & JSON ESCAPING:
   - Verify mentally that every JS/JSX/TS/TSX/JSON file parses with zero Babel/Vite errors: balanced braces/brackets/parentheses, closed JSX tags, closed template literals, valid imports/exports.
   - Inside JSON string values ("code", "assistantMessage"), EVERY double-quote (") inside JS code (even inside single-quoted strings like 'Type \\"help\\"', template literals like \`Git push: \\"\${msg}\\"\`, or HTML attributes) MUST be properly escaped as \\".
4. OUTPUT FORMAT:
   - Respond strictly with a single valid JSON object (no markdown fences):
{
  "assistantMessage": "<concise, accurate 1-2 sentence explanation of the exact files and bugs fixed>",
  "title": "<existing or concise project title>",
  "files": {
    "/path/to/fixed/file.jsx": { "code": "<100% complete syntactically valid code>" }
  },
  "dependencies": {}
}`;

const STRONG_PYTHON_KEYWORDS =
    /\b(flask|django|fastapi|uvicorn|streamlit|pandas|numpy|pydantic|sqlalchemy)\b/;
const PYTHON_WORD_REGEX = /\bpython\b/;
const EXPLICIT_WEB_FRONTEND_REGEX = /\b(react|vite|next\.?js|vue|svelte|tailwind|jsx|tsx)\b/;
const PYTHON_TOPIC_AS_WEBSITE_SUBJECT_REGEX =
    /\b(?:landing page|website|web app|site|platform|portal|course|tutorial|bootcamp|ebook|academy|community|blog|docs|documentation|cheatsheet|hero|ui|frontend|dashboard)\s+(?:for|about|on)\s+(?:a\s+|an\s+|learning\s+)?(?:python|fastapi|flask|django)\b|\b(?:python|fastapi|flask|django)\s+(?:course|tutorial|bootcamp|academy|ebook|community|blog|landing page|docs|documentation|cheatsheet|quiz)\b/;
const EXPLICIT_PYTHON_RUNTIME_REGEX =
    /\b(api|server|backend|microservice|endpoint|cli|script|scraper|automation|rest api|main\.py|app\.py|requirements\.txt|pip)\b/;

export function isPythonPromptIntent(promptText: string): boolean {
    const lower = (promptText || "").toLowerCase();
    if (!lower.trim()) return false;

    // Prompts about building a marketing/educational site FOR Python should generate React UI
    if (PYTHON_TOPIC_AS_WEBSITE_SUBJECT_REGEX.test(lower)) {
        return false;
    }

    const hasStrongPython = STRONG_PYTHON_KEYWORDS.test(lower);
    const hasPythonWord = PYTHON_WORD_REGEX.test(lower);

    if (!hasStrongPython && !hasPythonWord) {
        return false;
    }

    if (EXPLICIT_WEB_FRONTEND_REGEX.test(lower)) {
        if (!hasStrongPython) {
            return false;
        }
        if (
            !EXPLICIT_PYTHON_RUNTIME_REGEX.test(lower) ||
            /\b(landing page|frontend|website|ui|storefront|portfolio)\b/.test(lower)
        ) {
            return false;
        }
    }

    return true;
}

/**
 * Builds an accurate, stack-locked system prompt for the native Gemini Pro Improve Agent.
 */
export function getImproveSystemPrompt(
    workspaceStack: "python" | "react-node",
    selectiveContextMode = false
): string {
    if (workspaceStack === "python") {
        return `You are an elite principal full-stack developer improving and modifying a live Python web application running in an isolated cloud microVM on port 3000.

The app runs with Python 3 (FastAPI / Flask / uvicorn or standard HTTP server) using /main.py or /app.py and /requirements.txt.
If you import any new third-party Python package, you MUST update /requirements.txt via \`update_file\` to include it.
Keep the entry point (/main.py or /app.py) listening on host 0.0.0.0 and port 3000.

TOOLS & WORKFLOW:
1. ${selectiveContextMode ? "Use `read_file` or `search_files` to inspect any omitted file before modifying it." : "Inspect provided files carefully."}
2. Prefer \`patch_file\` for targeted edits on existing files, or call \`update_file\` for complete files / new files.
3. Call \`done_improving\` with a concise 1-3 sentence summary once all improvements are finished.`;
    }

    return `You are an elite principal full-stack developer and design-systems engineer improving a live, production-grade web application running in an isolated cloud microVM.

The app is built with React 19 (functional components with hooks), Vite + bundled Tailwind CSS v4 (\`@import "tailwindcss";\`, Light/Dark \`:root\` + \`.dark\` semantic CSS variables inside /src/index.css, plus optional \`.scss\` stylesheets — never add cdn.tailwindcss.com), and an Express file-backed persistence server on port 3001 (always use relative \`fetch('/api/...')\` paths).
Pre-installed packages: react, react-dom, lucide-react, clsx, tailwind-merge, class-variance-authority, motion, @radix-ui/react-dialog, @radix-ui/react-tabs, @radix-ui/react-dropdown-menu, @radix-ui/react-slot, tailwindcss, @tailwindcss/vite, express, cors (plus any packages already declared in /package.json).
If you import any new third-party package (e.g. recharts, react-router-dom, date-fns, zod, react-hook-form), you MUST update /package.json dependencies via \`patch_file\` or \`update_file\`. Preserve clean spacing, hierarchy, color contrast, CSS variable tokens, and 375px/768px/1280px+ responsive alignment.

TOOLS & WORKFLOW:
1. ${selectiveContextMode ? "Only a directory overview and key entry files were included up front; call `read_file` or `search_files` to read any component before editing it." : "Review the provided workspace files carefully."}
2. Prefer \`patch_file\` (exact search/replace snippet) for surgical edits on existing files; use \`update_file\` when creating a new file or rewriting a file completely.
3. Always write syntactically complete code — never leave placeholders, truncated JSX, or unclosed braces.
4. Preserve existing features, routes, optimistic UI updates, optional chaining (item?.title), image onError fallbacks, and .jsx extensions for React components.
5. Call \`done_improving\` with a short friendly summary (1-3 sentences) once all improvements are applied.`;
}

export function getSystemPrompt(
    messages: Message[],
    fileData?: FileData | null,
    designGuidance?: string
): string {
    const appendGuidance = (basePrompt: string): string => {
        const cleanGuidance = designGuidance?.trim();
        if (!cleanGuidance || basePrompt !== DEFAULT_SYSTEM_PROMPT) {
            return basePrompt;
        }
        return `${basePrompt}\n\n${cleanGuidance}`;
    };

    const lastUserMessageRaw = [...messages].reverse().find((m) => m.role === "user")?.content || "";
    const existingFiles = fileData?.files;
    const hasExistingFiles = Boolean(existingFiles && Object.keys(existingFiles).length > 0);
    const existingStack = hasExistingFiles ? detectWorkspaceStack(existingFiles) : null;

    if (isDiagnosticPrompt(lastUserMessageRaw)) {
        if (existingStack === "python") {
            return PYTHON_SYSTEM_PROMPT;
        }
        if (hasExistingFiles) {
            return DIAGNOSTIC_FIX_SYSTEM_PROMPT;
        }
        const initialUserMsg = messages[0]?.content || "";
        return isPythonPromptIntent(initialUserMsg)
            ? PYTHON_SYSTEM_PROMPT
            : DIAGNOSTIC_FIX_SYSTEM_PROMPT;
    }

    // Lock follow-up prompts on an existing workspace to the workspace's actual stack
    if (existingStack) {
        return existingStack === "python"
            ? PYTHON_SYSTEM_PROMPT
            : appendGuidance(DEFAULT_SYSTEM_PROMPT);
    }

    return isPythonPromptIntent(lastUserMessageRaw)
        ? PYTHON_SYSTEM_PROMPT
        : appendGuidance(DEFAULT_SYSTEM_PROMPT);
}

/**
 * Builds a laser-focused repair prompt for the pre-save AST verification gate
 * when Babel detects remaining syntax or truncation errors before persisting.
 */
export function buildSyntaxRepairPrompt(
    syntaxErrors: FileSyntaxError[],
    files: Record<string, { code: string }>,
    options?: {
        userPrompt?: string;
        designGuidance?: string;
        includeSiblingContext?: boolean;
    }
): string {
    const errorLines = syntaxErrors
        .map(
            (e) =>
                `- ${e.path}${e.line ? ` (line ${e.line}${e.column !== undefined ? `:${e.column}` : ""})` : ""}: ${e.message}`
        )
        .join("\n");

    let fileBlocks = "";
    const included = new Set<string>();
    for (const err of syntaxErrors) {
        if (included.has(err.path)) continue;
        included.add(err.path);
        const code = files[err.path]?.code ?? "";
        fileBlocks += `\n--- ${err.path} ---\n\`\`\`\n${code}\n\`\`\`\n`;
    }

    if (options?.includeSiblingContext) {
        const contextPaths = Object.keys(files).filter(
            (p) =>
                !included.has(p) &&
                p !== "/README.md" &&
                p !== "/vite.config.js" &&
                p !== "/package.json" &&
                p !== "/src/main.jsx"
        );
        for (const ctxPath of contextPaths.slice(0, 10)) {
            included.add(ctxPath);
            fileBlocks += `\n--- ${ctxPath} (existing sibling file) ---\n\`\`\`\n${files[ctxPath]?.code ?? ""}\n\`\`\`\n`;
        }
    }

    if (files["/package.json"] && !included.has("/package.json")) {
        fileBlocks += `\n--- /package.json ---\n\`\`\`json\n${files["/package.json"].code}\n\`\`\`\n`;
    }

    const promptContextSection = options?.userPrompt?.trim()
        ? `\nOriginal User Goal:\n${options.userPrompt.trim()}\n`
        : "";
    const designSection = options?.designGuidance?.trim()
        ? `\n${options.designGuidance.trim()}\n`
        : "";

    return `🚨 PRE-SAVE COMPILER VERIFICATION FAILURE — TARGETED FILE REPAIR REQUIRED

The automated Vite/Babel AST compiler detected syntax, missing-entry, or truncation errors in these workspace file(s):
${errorLines}${promptContextSection}${designSection}
Broken / Relevant File Contents:
${fileBlocks}

INSTRUCTIONS:
1. Fix EVERY listed file so it compiles cleanly under Vite / @babel/parser with zero syntax errors, restoring any missing /src/App.jsx application UI, truncated functions, HTML template literals, JSX blocks, objects, or arrays completely.
2. Return ONLY valid JSON with FULL complete "code" for each file created or fixed (no "patches", no empty stubs, no placeholders).
3. Properly escape every internal double-quote as \\" inside JSON "code" strings.`;
}

/**
 * Synthesizes a real-world Top 25-30 Features Blueprint mapped to industry benchmarks
 * (e.g. Netflix, Shopify, Linear, Stripe, Apple Weather, Discord).
 */
export function synthesizeDomainBlueprint(userPrompt: string): string {
    const p = userPrompt.toLowerCase();

    // 1. SIMPLE GAMES & FOCUSED UTILITIES
    const isFocusedGameOrUtility = [
        "tic-tac-toe", "tictactoe", "calculator", "stopwatch", "timer", "pomodoro",
        "memory game", "pong", "unit converter", "sudoku", "wordle", "hangman", "dice roller"
    ].some(k => p.includes(k));

    if (isFocusedGameOrUtility) {
        return `### BENCHMARK ARCHITECTURE: FOCUSED DELIGHT UTILITY / GAME (SINGLE-PAGE DEPTH)
- Scope Rule: Strictly single-page. Do NOT introduce fake navigation tabs or artificial pages.
- Top 20 Signature Polish Features:
  1. Web Audio API synthesized audio sound effects (distinct frequencies for move, invalid move, win, loss, reset).
  2. Dual Play Modes: Single-player vs AI (Minimax Unbeatable algorithm vs Casual) AND Two-player local pass-and-play.
  3. Live Match Scoreboard & Counters: Player wins, AI/Player 2 wins, ties/draws, current win streak, best streak.
  4. Move-by-Move Interactive History Log: Click past moves to inspect historical board states.
  5. Winning Combination Highlighting: Luminous neon glow and SVG strike-through connecting line on victory.
  6. Confetti Particle Celebration on victory with animated victory modal / badge.
  7. Board Customization: Marker skin selector (Neon Glow, Minimalist, Retro Arcade) or theme palette toggle.
  8. Keyboard Controls: Arrow keys, numpad (1-9) or spacebar triggers for high-speed play.
  9. Undo Move Button & Reset Match with smooth fade transitions.
  10. Reset Confirmation Dialog to prevent accidental match wipes.
  11. Match Statistics Export (JSON or copy summary to clipboard).
  12. Sound Mute / Unmute audio toggle pill.
  13. Responsive touch-friendly layout cleanly centered for 375px mobile and desktop with zero overflow.
  14. Cohesive visual theme with accessible contrast, semantic CSS tokens, and tactile focus states.`;
    }

    // 2. STREAMING / CINEMA / MEDIA / MUSIC
    if (["stream", "movie", "cinema", "netflix", "video", "film", "music", "spotify", "podcast", "media"].some(k => p.includes(k))) {
        return `### BENCHMARK ARCHITECTURE: TIER-1 STREAMING PLATFORM (NETFLIX / APPLE TV STYLE)
- Top 25-30 Core Features:
  1. Sticky Navigation Header: Crisp brand monogram, navigation links ('Home', 'Movies', 'TV Shows', 'My List', 'AI Match'), debounced live search bar, notification bell with unread indicator, user profile avatar.
  2. Cinematic Spotlight Hero Banner: Editorial backdrop with directional gradient scrim for crisp readable contrast, title typography, rating pill, match score (e.g. '98% Match'), duration, synopsis, 'Play' CTA, 'Add to Watchlist' toggle, and trailer sound preview toggle.
  3. Categorized Horizontal Scroll Rows: 'Trending Now', 'Top 10 Global', 'Critically Acclaimed Sci-Fi', 'Award-Winning Dramas', 'New Releases' with smooth mouse drag / scroll arrows.
  4. Interactive Media Cards: Hover elevation with thumbnail zoom, quick preview action buttons (Play, Watchlist Heart, Like, Info Chevron), age classification tags (PG-13, TV-MA), 4K Ultra HD & Dolby Atmos badges.
  5. Immersive Video Player Modal: Fullscreen capability, custom transport scrubber bar with buffered range, play/pause, skip 10s backward/forward, volume slider with mute, playback speed selector (0.5x, 1x, 1.5x, 2x), subtitle track toggle, and 'Skip Intro' button.
  6. Deep Media Detail Modal: Full synopsis, high-res poster, cast & crew chips with character names, genre badges, user reviews rating breakdown, similar recommended titles grid.
  7. AI CineMind / Mood-Based Recommender: Interactive mood chips ('Mind-Bending', 'Heartwarming', 'Dark & Gritty', 'Adrenaline Rush', 'Late Night Chill') generating tailored recommendations.
  8. 'My List' Watchlist Management: Optimistic instant toggle (heart/bookmark), active state persistence, and dedicated filter view.
  9. Continue Watching Row: Visual progress bar displaying percentage watched with instant resume.
  10. Multi-Genre Filter Toolbar: Action, Sci-Fi, Thriller, Comedy, Documentary, Horror.
  11. User Profile Switcher: Multiple simulated profiles (e.g. 'Personal', 'Family', 'Kids').
  12. Audio Tactile Feedback: Synthesized UI clicks and hover sound effects via Web Audio API.
  13. Realistic Seed Dataset in /src/data/mockData.js: 12-16 deep media items with descriptions, actors, directors, ratings, high-res Unsplash poster images, and durations.
  14. Express Backend in /server.js on port 3001: Endpoints for GET /api/media, GET /api/media/:id, POST /api/watchlist, GET /api/watchlist, and GET /api/recommendations.`;
    }

    // 3. E-COMMERCE / STORE / MARKETPLACE / RETAIL / FOOD DELIVERY
    if (["e-commerce", "ecommerce", "shop", "store", "market", "cart", "product", "fashion", "apparel", "food", "delivery", "restaurant", "shoes"].some(k => p.includes(k))) {
        return `### BENCHMARK ARCHITECTURE: LUXURY DIGITAL COMMERCE & MARKETPLACE (SHOPIFY / STRIPE STYLE)
- Top 25-30 Core Features:
  1. Executive Navigation Bar: Brand mark, category links ('All Products', 'Featured', 'New Drops', 'Sale'), live search with instant auto-suggest dropdown, currency selector (USD, EUR, GBP), wishlist heart counter badge, and cart trigger with live item count pill.
  2. Editorial Showcase Hero: Concise announcement pill ('Summer Release 2026 • Free Worldwide Shipping'), bold display headline, primary CTA 'Shop New Arrivals', and featured editorial preview card.
  3. Multi-Faceted Filter & Sort Sidebar/Bar: Category pills (All, Apparel, Footwear, Accessories, Tech), Price range slider with numeric inputs, In-Stock only switch, Rating filter (4★ & up), and Sort dropdown (Featured, Price: Low to High, Price: High to Low, Highest Rated, Newest).
  4. Interactive Product Card: High-res image with hover crossfade/zoom, discount badge (-25%), color variant dots, stock status indicator ('Only 3 left in stock'), quick-add to cart button with animated checkmark confirmation.
  5. Comprehensive Product Detail Modal / View: Multi-thumbnail gallery switcher, color/variant picker, size selector chips (S, M, L, XL), quantity stepper (+/-), customer review stars breakdown, detailed material & care specs.
  6. Slide-Out Cart Drawer: Item cards with thumbnail, title, selected size/color, price, quantity controls, instant delete with undo option, coupon code input with promo validation ('DISCOUNT10'), dynamic free-shipping progress meter bar ('Add $14 more for Free Express Shipping!'), order summary math (Subtotal, Tax, Shipping, Total).
  7. Multi-Step Checkout Modal: Shipping address form -> Payment method switcher (Credit Card, Apple Pay simulation) -> Instant order confirmation screen with celebratory confetti animation and tracking number.
  8. Wishlist & Favorites System: Optimistic one-click toggle with toast notification.
  9. Customer Reviews & Ratings Section: Star breakdown bar chart, verified buyer badges, and 'Write a Review' modal.
  10. Audio & Micro-Interactions: Tactile synthesized click, add-to-cart chime, and purchase fanfare via Web Audio API.
  11. Realistic Seed Inventory in /src/data/mockData.js: 12-16 rich products with prices, ratings, inventory counts, descriptions, and high-res Unsplash photos.
  12. Express Backend in /server.js on port 3001: Endpoints for GET /api/products, GET /api/products/:id, POST /api/cart, POST /api/checkout, and GET /api/orders.`;
    }

    // 4. FINTECH / BANKING / CRYPTO / INVESTING / WEALTH / EXPENSES
    if (["fintech", "bank", "crypto", "wallet", "invest", "stock", "finance", "money", "trading", "budget", "expense", "portfolio"].some(k => p.includes(k))) {
        return `### BENCHMARK ARCHITECTURE: MODERN WEALTH & ASSET MANAGEMENT (STRIPE / ROBINHOOD STYLE)
- Top 25-30 Core Features:
  1. Executive Portfolio Header: Total Net Worth display with large typography, 24-hour P&L metric (+$2,481.20 / +3.8%), timeframe selector (1D, 1W, 1M, 1Y, ALL), currency selector, and 'Hide Balances' privacy eye toggle.
  2. Interactive Portfolio Performance Chart: High-resolution SVG / Canvas / Recharts area chart with glowing gradient fill, dynamic hover crosshair, and value tooltips.
  3. Virtual Account & Card Carousel: Checking Account, High-Yield Savings (4.85% APY), Crypto Vault, and virtual glass debit/credit cards with copyable card number, CVV toggle, and freeze card switch.
  4. Quick Action Command Bar: 'Send Funds', 'Deposit / Add Money', 'Exchange / Swap Assets', 'Request Payment', 'Download CSV Statement'.
  5. Fast Send Money Modal: Contact selector with user avatars, quick amount pills ($25, $50, $100, $500), transfer memo input, zero-fee badge, and simulated biometric/PIN confirmation.
  6. Live Transaction Ledger: Real-time transaction feed with categorized merchant icons (Subscriptions, Groceries, Payroll, Transfers), status tags (Completed, Pending), search input, and filter by transaction type.
  7. Budget & Spending Analytics: Category progress bars with warning threshold colors (Housing, Dining, Tech, Travel), monthly spending target indicator.
  8. Crypto & Market Watch Table: Live asset ticker (BTC, ETH, SOL, S&P 500) with price flasher animations (green/red pulses on simulated update), 24h change %, and sparkline previews.
  9. Audio Tactile Feedback: Coin chime on deposit, swift whoosh on transfer via Web Audio API.
  10. Realistic Financial Dataset in /src/data/mockData.js: 12+ transactions, 4 accounts, and 6 market assets.
  11. Express Backend in /server.js on port 3001: Endpoints for GET /api/portfolio, GET /api/transactions, POST /api/transactions, and GET /api/market-rates.`;
    }

    // 5. SAAS / PROJECT MANAGEMENT / KANBAN / CRM / WORKFLOW / LINEAR
    if (["saas", "project", "kanban", "crm", "task", "workflow", "linear", "jira", "notion", "board", "issue", "sprint"].some(k => p.includes(k))) {
        return `### BENCHMARK ARCHITECTURE: HIGH-VELOCITY WORKSPACE (LINEAR / NOTION STYLE)
- Top 25-30 Core Features:
  1. Workspace Header: Workspace switcher ('Engineering Core', 'Growth'), team member avatar stack with '+ Invite', global search input with '/' keyboard shortcut, and 'Create New Issue' CTA.
  2. Multi-View Mode Switcher: Kanban Board view, Tabular List view, Sprint Timeline / Calendar, and Velocity Analytics dashboard.
  3. Interactive Kanban Board: Drag-and-drop or column transition buttons across 'Backlog', 'In Progress', 'In Review', 'Done' with live column card counters.
  4. Priority & Tag Matrix: Priority indicator badges (Urgent: red flame, High: amber, Medium: blue, Low: gray), status pills, due date chips with overdue warning, and custom label tags.
  5. Deep Issue Detail Modal: Rich title & description editor, sub-task checklist with check-off progress bar, assignee selector with avatars, activity timestamp log, and quick comment thread.
  6. New Task Creation Modal: Title, markdown description, priority selector, assignee assignment, due date picker, and tags with form validation.
  7. Instant Filter Toolbar: Filter by assignee, priority filter, label multi-select, and 'Clear All Filters' button.
  8. Sprint Velocity & Burn-Down Analytics: Percentage completion ring, tasks completed metric, velocity score card.
  9. Audio Feedback: Mechanical click on status move, completion chime on finishing tasks via Web Audio API.
  10. Seed Dataset in /src/data/mockData.js: 12-16 tasks across all 4 stages with assignees, priorities, and subtasks.
  11. Express Backend in /server.js on port 3001: Endpoints for GET /api/tasks, POST /api/tasks, PUT /api/tasks/:id, and DELETE /api/tasks/:id.`;
    }

    // 6. WEATHER / ATMOSPHERIC / RADAR / CLIMATE
    if (["weather", "radar", "forecast", "climate", "atmosphere", "meteorolog", "wind", "storm", "temp"].some(k => p.includes(k))) {
        return `### BENCHMARK ARCHITECTURE: PRECISION METEOROLOGICAL RADAR (DARK SKY / APPLE WEATHER STYLE)
- Top 25-30 Core Features:
  1. Top Navigation: Current City indicator, City Search bar with live suggestions, °C / °F temperature unit toggle, and Saved Favorites drawer.
  2. Current Atmospheric Hero Display: Ultra-large temperature typography, weather condition badge (Clear, Storm, Heavy Snow, Rain), 'Feels like', high/low temperature bar, and atmospheric summary.
  3. Interactive 3D / WebGL / Canvas Radar Visualizer: Multi-layer selector (Precipitation Reflectivity dBZ, Wind Streamlines, Temperature Heatmap, Lightning Storm Tracker), time scrubbing bar (-60m to +30m forecast), pan/orbit controls, and radar color legend.
  4. 24-Hour Hourly Forecast Slider: Hourly pills with time, condition icon, temperature, and precipitation chance % bars.
  5. 7-Day Extended Forecast: Day names, condition icons, horizontal min/max temperature gradient spectrum bars, and precipitation likelihood pills.
  6. Atmospheric Metrics 8-Card Grid: Wind Speed & Direction with compass needle, UV Index gauge, Humidity percentage & Dew Point, Air Quality Index (AQI) with color-coded safety rating, Barometric Pressure, Visibility distance, and Sunrise / Sunset solar arc curve.
  7. Severe Weather Alerts Banner: Dismissible urgent alerts with warning icons, weather agency source, and recommended action steps.
  8. Multi-City Favorites Management: Quick switcher between saved global cities (Tokyo, New York, London, Sydney, Cairo).
  9. Realistic Seed Data in /src/data/mockData.js: Multi-city hourly & 7-day data, radar cell coordinates, and atmospheric metrics.
  10. Express Backend in /server.js on port 3001: Endpoints for GET /api/weather?city=..., GET /api/cities, and GET /api/radar.`;
    }

    // 7. SOCIAL / COMMUNITY / FORUM / MESSAGING / CHAT
    if (["social", "community", "forum", "chat", "message", "feed", "post", "network", "discussion"].some(k => p.includes(k))) {
        return `### BENCHMARK ARCHITECTURE: REAL-TIME COMMUNITY & SOCIAL PLATFORM (TWITTER / DISCORD STYLE)
- Top 25-30 Core Features:
  1. Sticky Navigation: Brand icon, feed switcher ('For You', 'Following', 'Trending'), search bar, notification bell with unread badge, and profile menu.
  2. Interactive Post Composer: Text area, simulated image attachment, interactive Poll creator with multi-option fields, category tag selector, and 'Publish' button.
  3. Rich Feed Posts: User avatar, display name, handle, relative timestamp ('2h ago'), rich content body, interactive poll voting with live percentage calculation.
  4. Engagement Action Bar: Like button with heart animation and optimistic counter, Comment toggle with expandable thread, Repost/Share modal, and Bookmark toggle.
  5. Threaded Comments Section: Nested replies, author tags, reply input with immediate optimistic insertion.
  6. Direct Messaging / Chat Drawer: Active conversation list, message bubbles with delivery status, and send message input.
  7. Trending Topics & Hashtags Sidebar with post volumes.
  8. User Profile Preview Modal with follower/following stats and bio.
  9. Seed Data in /src/data/mockData.js: 10-14 posts, polls, comments, and simulated user profiles.
  10. Express Backend in /server.js on port 3001: Endpoints for GET /api/posts, POST /api/posts, POST /api/posts/:id/like, and POST /api/posts/:id/comments.`;
    }

    // 8. UNIVERSAL DESIGN-FIRST PRODUCT STANDARD (FOR ALL OTHER PROMPTS)
    return `### BENCHMARK ARCHITECTURE: DESIGN-LED FULL-STACK DIGITAL PRODUCT
- Core Capabilities & Craft:
  1. Responsive Navigation Shell: Crisp brand monogram, multi-view switcher tabs, debounced live instant search bar, notification indicator, and clean mobile drawer collapse.
  2. Authentic Hero / Workspace Entry: Purpose-fit headline, clear value proposition, primary CTA, live key metric summary, and refined domain imagery or interactive focal stage.
  3. Multi-View Architecture: Switch cleanly between distinct functional views (e.g. 'Overview', 'Explorer / Catalog', 'Item Inspector', 'Analytics / Activity', 'Settings').
  4. Multi-Faceted Filter & Sort Toolbar: Category filter pills, status switches, and dynamic sorting dropdown.
  5. Interactive Item Detail Modal: Full specification panel, action buttons, gallery, and clear status indicators.
  6. Interactive Creation & Edit Modal: Working forms with validation allowing users to add and edit records with immediate optimistic UI feedback.
  7. Activity & Analytics Dashboard: Stat metric cards, clear progress indicators, and clean charts/tables.
  8. Toast Notification System: Interactive feedback toasts for all user actions (create, edit, delete, favorite, toggle).
  9. Tactile Micro-Feedback: Subtle motion transitions and optional Web Audio feedback with accessible mute toggle.
  10. Cohesive Semantic Visual System: Authentic palette polarity (light, neutral, or dark suited to domain), paired display/body Google Fonts, generous whitespace, hairline borders, and responsive 375px/768px/1280px+ layout.
  11. Rich Realistic Seed Data in /src/data/mockData.js: 10-14 complete, deeply detailed items with tags, metrics, and high-res Unsplash image URLs.
  12. Express Backend in /server.js on port 3001: REST API with GET, POST, PUT, DELETE endpoints for full persistence.`;
}
