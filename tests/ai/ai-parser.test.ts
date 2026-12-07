import { describe, it, expect } from "vitest";
import {
  parseLlmJson,
  normalizeFilePaths,
  ensureStandardFiles,
  repairTruncatedCode,
  validateProjectSyntax,
  isJsSyntaxValid,
  canAcceptPartialLlmFiles,
  isEmergencyFallbackAppStub,
  createStreamingJsonFileExtractor,
} from "@/lib/ai-json-parser";
import {
  canonicalizeWorkspacePath,
  toSandboxRelativePath,
} from "@/lib/workspace-paths";

describe("AI Code Generation & LLM JSON Parser", () => {
  it("should parse pure valid JSON cleanly and canonicalize /App.jsx to /src/App.jsx", () => {
    const raw = JSON.stringify({
      assistantMessage: "Built a counter",
      title: "Counter App",
      files: { "/App.jsx": { code: "export default function App() {}" } },
      dependencies: { "lucide-react": "^1.0.0" },
    });

    const parsed = parseLlmJson(raw);
    expect(parsed.title).toBe("Counter App");
    expect(parsed.files["/src/App.jsx"].code).toContain("export default");
    expect(parsed.files["/App.jsx"]).toBeUndefined();
  });

  it("should extract JSON wrapped in markdown code fences", () => {
    const raw = "```json\n" + JSON.stringify({
      assistantMessage: "Wrapped in markdown",
      title: "Fenced App",
      files: { "/src/App.jsx": { code: "const a = 1;" } },
    }) + "\n```";

    const parsed = parseLlmJson(raw);
    expect(parsed.title).toBe("Fenced App");
    expect(parsed.files["/src/App.jsx"].code).toBe("const a = 1;");
  });

  it("should repair unclosed JSON with missing trailing braces", () => {
    const raw = `{\n  "assistantMessage": "Partial output",\n  "title": "Truncated App",\n  "files": {\n    "/src/App.jsx": { "code": "console.log('hello');"`;

    const parsed = parseLlmJson(raw);
    expect(parsed.title).toBe("Truncated App");
    expect(parsed.files["/src/App.jsx"].code).toBe("console.log('hello');");
  });

  it("should sanitize unescaped control characters inside code blocks", () => {
    const raw = `{\n  "assistantMessage": "Fixed",\n  "title": "Control Char App",\n  "files": {\n    "/src/App.jsx": { "code": "line 1\u0007\u0008\u001Fline 2" }\n  }\n}`;

    const parsed = parseLlmJson(raw);
    expect(parsed.title).toBe("Control Char App");
    expect(parsed.files["/src/App.jsx"].code).toContain("line 1");
  });

  it("should handle trailing commas in arrays and objects", () => {
    const raw = `{\n  "assistantMessage": "Commas",\n  "title": "Trailing Comma App",\n  "files": {\n    "/src/App.jsx": { "code": "export default App;" },\n  },\n  "dependencies": { "lucide-react": "latest", },\n}`;

    const parsed = parseLlmJson(raw);
    expect(parsed.title).toBe("Trailing Comma App");
    expect(parsed.dependencies?.["lucide-react"]).toBe("latest");
  });

  it("should repair JSON truncated inside code string", () => {
    const raw = `{\n  "assistantMessage": "Streak tracker",\n  "title": "Streak App",\n  "files": {\n    "/src/App.jsx": { "code": "export default function App() { return <div>hello</div>;`;
    const parsed = parseLlmJson(raw);
    expect(parsed.title).toBe("Streak App");
    expect(parsed.files["/src/App.jsx"].code).toContain("export default");
  });

  it("should parse modular Lovable-style multi-file architecture with components and hooks", () => {
    const raw = JSON.stringify({
      assistantMessage: "Created habit streak tracker with modular architecture",
      title: "Habit Tracker",
      files: {
        "/src/App.jsx": { code: "import Header from './components/Header.jsx'; export default function App() {}" },
        "/src/components/Header.jsx": { code: "export default function Header() {}" },
        "/src/components/HeatmapGrid.jsx": { code: "export default function HeatmapGrid() {}" },
        "/src/components/ui/Button.jsx": { code: "export function Button() {}" },
        "/src/components/ui/Card.jsx": { code: "export function Card() {}" },
        "/src/hooks/useHabits.js": { code: "export function useHabits() {}" },
        "/src/lib/utils.js": { code: "export function cn() {}" },
        "/server.js": { code: "import express from 'express';" },
        "/README.md": { code: "# Habit Tracker" },
      },
      dependencies: {
        "lucide-react": "^1.16.0",
      },
    });

    const parsed = parseLlmJson(raw);
    expect(Object.keys(parsed.files)).toHaveLength(9);
    expect(parsed.files["/src/components/Header.jsx"]).toBeDefined();
    expect(parsed.files["/src/components/HeatmapGrid.jsx"]).toBeDefined();
    expect(parsed.files["/src/components/ui/Button.jsx"]).toBeDefined();
    expect(parsed.files["/src/hooks/useHabits.js"]).toBeDefined();
    expect(parsed.files["/server.js"]).toBeDefined();
  });

  it("should canonicalize root /components/* and eliminate root /App.jsx duplication", () => {
    const rawFiles = {
      "/App.jsx": { code: "root app" },
      "/src/App.jsx": { code: "src app canonical" },
      "/components/Header.jsx": { code: "header" },
      "/hooks/useStreak.js": { code: "streak hook" },
      "/lib/helpers.js": { code: "helpers" },
    };

    const normalized = normalizeFilePaths(rawFiles);
    expect(normalized["/App.jsx"]).toBeUndefined();
    expect(normalized["/src/App.jsx"].code).toBe("src app canonical");
    expect(normalized["/src/components/Header.jsx"]).toBeDefined();
    expect(normalized["/src/hooks/useStreak.js"]).toBeDefined();
    expect(normalized["/src/lib/helpers.js"]).toBeDefined();
  });

  it("should ensure standard files including utils.js and README.md", () => {
    const rawFiles = {
      "/src/App.jsx": { code: "export default function App() {}" },
    };

    const { files } = ensureStandardFiles(rawFiles, {}, "My Habit App");
    expect(files["/src/lib/utils.js"]).toBeDefined();
    expect(files["/src/lib/utils.js"].code).toContain("clsx");
    expect(files["/README.md"]).toBeDefined();
    expect(files["/README.md"].code).toContain("My Habit App");
    expect(files["/index.html"]).toBeDefined();
    expect(files["/vite.config.js"]).toBeDefined();
    expect(files["/package.json"]).toBeDefined();
    expect(files["/src/main.jsx"]).toBeDefined();
  });

  it("should automatically repair truncated arrays and missing named exports across project files", () => {
    const rawFiles = {
      "/src/data/mockData.js": {
        code: `export const INITIAL_MEDIA = [\n  { id: '1', title: 'Movie 1' },\n  { id: '2', title: 'Movie 2' }`,
      },
      "/src/components/AICineMind.jsx": {
        code: `import React from 'react';\nimport { MOOD_CATEGORIES } from '../data/mockData';\nexport function AICineMind() { return null; }`,
      },
      "/src/components/TruncatedCard.jsx": {
        code: `export function TruncatedCard() {\n  return <div className="card" size=`,
      },
    };

    const { files } = ensureStandardFiles(rawFiles, {}, "Streaming App");

    // Array should be auto-closed with ];
    expect(files["/src/data/mockData.js"].code).toContain("];");
    // MOOD_CATEGORIES should be auto-exported as a fallback
    expect(files["/src/data/mockData.js"].code).toContain("export const MOOD_CATEGORIES =");
    // Truncated size= should be stripped and closed cleanly
    expect(files["/src/components/TruncatedCard.jsx"].code).not.toContain("size=");
    expect(isJsSyntaxValid(files["/src/components/TruncatedCard.jsx"].code, "/src/components/TruncatedCard.jsx")).toBe(true);
  });

  it("should recover full files without truncation when LLM emits unescaped inner double quotes in JSON code values", () => {
    const appCode = `export default function App() {\n  const commitMsg = "init";\n  const log = \`Git commit pushed (2 files): "\${commitMsg}"\`;\n  return <div>{log}</div>;\n}`;
    const panelCode = `export default function BottomPanel() {\n  const hint = 'Type "help" for available commands.';\n  return <p>{hint}</p>;\n}`;
    const utilsCode = `export function buildHtml() {\n  return \`<!DOCTYPE html><html><head><meta charset="UTF-8" /></head><body>Ok</body></html>\`;\n}`;

    // Construct malformed JSON where internal " inside JS strings/templates/HTML are NOT JSON-escaped
    const malformedJson =
      `{\n` +
      `  "assistantMessage": "Built VS Code Web Studio with terminal & git",\n` +
      `  "title": "VS Code Web Studio",\n` +
      `  "files": {\n` +
      `    "/src/App.jsx": {\n      "code": "${appCode.replace(/\n/g, "\\n")}"\n    },\n` +
      `    "/src/components/BottomPanel.jsx": {\n      "code": "${panelCode.replace(/\n/g, "\\n")}"\n    },\n` +
      `    "/src/lib/utils.js": {\n      "code": "${utilsCode.replace(/\n/g, "\\n")}"\n    }\n` +
      `  },\n` +
      `  "dependencies": { "lucide-react": "^1.0.0" }\n` +
      `}`;

    const parsed = parseLlmJson(malformedJson);
    expect(parsed.title).toBe("VS Code Web Studio");
    expect(parsed.dependencies?.["lucide-react"]).toBe("^1.0.0");
    expect(parsed.files["/src/App.jsx"].code).toContain('Git commit pushed (2 files): "${commitMsg}"');
    expect(parsed.files["/src/App.jsx"].code).toContain("return <div>{log}</div>;");
    expect(parsed.files["/src/components/BottomPanel.jsx"].code).toContain("'Type \"help\" for available commands.'");
    expect(parsed.files["/src/lib/utils.js"].code).toContain('<meta charset="UTF-8" />');
    expect(isJsSyntaxValid(parsed.files["/src/App.jsx"].code!, "/src/App.jsx")).toBe(true);
    expect(isJsSyntaxValid(parsed.files["/src/components/BottomPanel.jsx"].code!, "/src/components/BottomPanel.jsx")).toBe(true);
    expect(isJsSyntaxValid(parsed.files["/src/lib/utils.js"].code!, "/src/lib/utils.js")).toBe(true);
  });

  it("should repair nested truncated callbacks/objects/arrays in strict LIFO order without Babel syntax errors", () => {
    const truncated = `export default function App() {
  const handleCommitGit = (msg) => {
    setOutputLogs((prev) => [
      { time: new Date().toLocaleTimeString(), message: \`Git commit pushed:`;

    const repaired = repairTruncatedCode(truncated, "/src/App.jsx");
    expect(isJsSyntaxValid(repaired, "/src/App.jsx")).toBe(true);
    expect(repaired).not.toContain(":`)");
  });

  it("should close nested JSX style expression braces before closing tag and leave valid JSX with contractions untouched", () => {
    const validWithContraction = `export function Banner() {\n  return <p className="text-sm">We're ready to deploy</p>;\n}`;
    expect(repairTruncatedCode(validWithContraction, "/src/Banner.jsx")).toBe(validWithContraction);

    const truncatedJsxProp = `export function Box() {\n  return (\n    <div style={{ color: 'red'`;
    const repairedJsx = repairTruncatedCode(truncatedJsxProp, "/src/Box.jsx");
    expect(isJsSyntaxValid(repairedJsx, "/src/Box.jsx")).toBe(true);
    expect(repairedJsx).toContain("/>");
  });

  it("should validate project syntax across JS/JSX/JSON and detect incomplete HTML templates", () => {
    const errors = validateProjectSyntax({
      "/src/App.jsx": { code: "export default function App() { return <div>ok</div>; }" },
      "/src/Broken.jsx": { code: "export function Broken() { return [{ msg: `hi`) ]; }" },
      "/src/lib/utils.js": { code: "export const doc = () => `<!DOCTYPE html><html><head>`;" },
      "/package.json": { code: "{ invalid json" },
    });

    const paths = errors.map((e) => e.path);
    expect(paths).not.toContain("/src/App.jsx");
    expect(paths).toContain("/src/Broken.jsx");
    expect(paths).toContain("/src/lib/utils.js");
    expect(paths).toContain("/package.json");
  });

  it("should recover patch blocks in fallback extraction even when replacement code has unescaped double quotes", () => {
    const raw = `{
  "assistantMessage": "Updated log line",
  "title": "Patch App",
  "files": {
    "/src/App.jsx": {
      "patches": [
        {
          "search": "const msg = 'hi';",
          "replace": "const msg = 'Type "help" now';"
        }
      ]
    }
  }
}`;
    const parsed = parseLlmJson(raw);
    expect(parsed.files["/src/App.jsx"].patches).toHaveLength(1);
    expect(parsed.files["/src/App.jsx"].patches?.[0].replace).toBe(`const msg = 'Type "help" now';`);
  });

  it("should reject root App.jsx truncated before any JSX return statement even when braces parse cleanly", () => {
    const truncatedGridCraftApp = `import React, { useState, useEffect } from 'react';
import AuthScreen from './components/AuthScreen';
export default function App() {
  const [user, setUser] = useState(() => {
    const saved = localStorage.getItem('gc_user');
    return saved ? JSON.parse(saved) : null;
  });
  useEffect(() => {
    if (!user) return;
  }, [user]);
  const handleCreateSheet = () => {
    const x = 1;
  };
}`;
    const errors = validateProjectSyntax({
      "/src/App.jsx": { code: truncatedGridCraftApp },
    });
    expect(errors).toHaveLength(1);
    expect(errors[0].path).toBe("/src/App.jsx");
    expect(errors[0].message).toContain("no return statement");

    const arrowApp = `const App = () => (<main>Ready</main>);\nexport default App;`;
    expect(validateProjectSyntax({ "/src/App.jsx": { code: arrowApp } })).toEqual([]);
  });

  it("should prefer extractPartialLlmResponse when jsonrepair clips files due to unescaped quotes", () => {
    const rawWithUnescapedQuoteAndMoreFiles = `{
  "assistantMessage": "Built app",
  "title": "Quote Recovery",
  "files": {
    "/src/BrokenBanner.jsx": { "code": "export function Banner() { return <div data-msg="hello">hi</div>; }" },
    "/src/components/Card.jsx": { "code": "export function Card() { return <section>Card</section>; }" },
    "/src/App.jsx": { "code": "import { Card } from './components/Card.jsx'; export default function App() { return <Card />; }" }
  }
}`;
    const parsed = parseLlmJson(rawWithUnescapedQuoteAndMoreFiles);
    expect(parsed.files["/src/components/Card.jsx"]).toBeDefined();
    expect(parsed.files["/src/App.jsx"]).toBeDefined();
    expect(isJsSyntaxValid(parsed.files["/src/App.jsx"].code ?? "", "/src/App.jsx")).toBe(true);
  });

  it("should canonicalize workspace and sandbox paths consistently", () => {
    expect(canonicalizeWorkspacePath("App.jsx")).toBe("/src/App.jsx");
    expect(canonicalizeWorkspacePath("/App.tsx")).toBe("/src/App.jsx");
    expect(canonicalizeWorkspacePath("/components/Nav.jsx")).toBe("/src/components/Nav.jsx");
    expect(canonicalizeWorkspacePath("hooks/useAuth.js")).toBe("/src/hooks/useAuth.js");
    expect(canonicalizeWorkspacePath("/lib/api.js")).toBe("/src/lib/api.js");
    expect(canonicalizeWorkspacePath("package.json")).toBe("/package.json");

    expect(toSandboxRelativePath("/App.jsx")).toBe("src/App.jsx");
    expect(toSandboxRelativePath("/components/Card.jsx")).toBe("src/components/Card.jsx");
    expect(toSandboxRelativePath("/package.json")).toBe("package.json");
  });

  it("should merge newly added dependencies and server deps into existing /package.json on follow-up turns", () => {
    const existingPkg = JSON.stringify(
      {
        name: "zephyre-app",
        version: "1.0.0",
        type: "module",
        scripts: { dev: "vite --host 0.0.0.0 --port 3000" },
        dependencies: {
          react: "^19.0.0",
          "react-dom": "^19.0.0",
          "lucide-react": "^1.16.0",
          clsx: "^2.1.1",
          "tailwind-merge": "^3.0.0",
        },
      },
      null,
      2
    );

    const { files, dependencies } = ensureStandardFiles(
      {
        "/src/App.jsx": { code: "export default function App() { return <main />; }" },
        "/server.js": { code: "import express from 'express'; const app = express();" },
        "/package.json": { code: existingPkg },
      },
      { recharts: "^2.15.0" },
      "Analytics Dashboard"
    );

    const updatedPkg = JSON.parse(files["/package.json"].code);
    expect(updatedPkg.dependencies.recharts).toBe("^2.15.0");
    expect(updatedPkg.dependencies.express).toBe("^4.21.2");
    expect(updatedPkg.dependencies.cors).toBe("^2.8.5");
    expect(updatedPkg.scripts.dev).toContain("server.js");
    expect(dependencies.recharts).toBe("^2.15.0");
    expect(dependencies.express).toBe("^4.21.2");
  });

  it("should keep existing /package.json untouched when no dependency or script changes are needed", () => {
    const customFormattingPkg = `{"name":"zephyre-app","type":"module","scripts":{"dev":"vite --host 0.0.0.0 --port 3000"},"dependencies":{"react":"^19.0.0","react-dom":"^19.0.0","lucide-react":"^1.16.0","clsx":"^2.1.1","tailwind-merge":"^3.0.0"}}`;
    const { files } = ensureStandardFiles(
      {
        "/src/App.jsx": { code: "export default function App() { return <div />; }" },
        "/package.json": { code: customFormattingPkg },
      },
      {},
      "Unchanged App"
    );

    expect(files["/package.json"].code).toBe(customFormattingPkg);
  });

  it("should leave malformed /package.json untouched so syntax validation flags it", () => {
    const brokenPkg = "{ invalid json";
    const { files } = ensureStandardFiles(
      {
        "/src/App.jsx": { code: "export default function App() { return <div />; }" },
        "/package.json": { code: brokenPkg },
      },
      { recharts: "^2.15.0" },
      "Broken Pkg App"
    );

    expect(files["/package.json"].code).toBe(brokenPkg);
    expect(validateProjectSyntax(files).some((e) => e.path === "/package.json")).toBe(true);
  });

  it("scaffolds React apps with bundled Tailwind CSS v4 instead of cdn.tailwindcss.com", () => {
    const { files } = ensureStandardFiles(
      {
        "/src/App.jsx": { code: "export default function App() { return <div className='p-4'>Hi</div>; }" },
        "/index.html": {
          code: `<!DOCTYPE html><html><head><script src="https://cdn.tailwindcss.com"></script></head><body><div id="root"></div></body></html>`,
        },
      },
      {},
      "Tailwind v4 App"
    );

    expect(files["/index.html"].code).not.toContain("cdn.tailwindcss.com");
    expect(files["/src/index.css"]?.code).toContain('@import "tailwindcss";');
    expect(files["/src/main.jsx"]?.code).toContain("import './index.css';");
    expect(files["/vite.config.js"]?.code).toContain("@tailwindcss/vite");
    const pkg = JSON.parse(files["/package.json"].code);
    expect(pkg.devDependencies?.tailwindcss).toBeDefined();
    expect(pkg.devDependencies?.["@tailwindcss/vite"]).toBeDefined();
  });

  it("streams completed files incrementally in single pass without waiting for full JSON end", () => {
    const extractor = createStreamingJsonFileExtractor();
    const fullPayload = JSON.stringify({
      assistantMessage: "Built files widget with \"files\": { decoy } inside prose",
      title: "Streaming App",
      files: {
        "/App.jsx": {
          code: 'import { Card } from "./components/Card"; export default function App() { return <Card\\ />; }',
        },
        "/src/components/PatchOnly.jsx": {
          patches: [{ search: "a", replace: "b" }],
        },
        "/src/components/Card.jsx": {
          code: "export function Card() { return <section>Card</section>; }",
        },
      },
      dependencies: {},
    });

    const emitted: Array<{ path: string; code: string }> = [];
    // Simulate uneven SSE chunks cutting right through strings and headers
    for (let i = 0; i < fullPayload.length; i += 23) {
      const slice = fullPayload.slice(0, Math.min(fullPayload.length, i + 23));
      emitted.push(...extractor.push(slice));
    }

    expect(emitted).toHaveLength(2);
    expect(emitted[0].path).toBe("/src/App.jsx");
    expect(emitted[0].code).toContain("<Card />");
    expect(emitted[1].path).toBe("/src/components/Card.jsx");

    // Simulate model failover resetting accumulated text
    const fallbackPayload = JSON.stringify({
      assistantMessage: "Failover stream",
      files: {
        "/src/components/Card.jsx": {
          code: "export function Card() { return <section>Fallback Card</section>; }",
        },
      },
    });
    const failoverEmitted = extractor.push(fallbackPayload);
    expect(failoverEmitted).toEqual([
      {
        path: "/src/components/Card.jsx",
        code: "export function Card() { return <section>Fallback Card</section>; }",
      },
    ]);
  });

  it("detects missing relative files and broken default/named cross-file exports in validateProjectSyntax", () => {
    const brokenFiles = {
      "/src/App.jsx": {
        code: `import React from 'react';
import MissingModal from './components/MissingModal';
import Header, { NonExistentBadge } from './components/Header';
import { Button } from './components/ui';
export default function App() { return <div><MissingModal /><Header /><NonExistentBadge /><Button /></div>; }`,
      },
      "/src/components/Header.jsx": {
        code: `export function HeaderTitle() { return <h1>Hi</h1>; }`,
      },
      "/src/components/ui/index.js": {
        code: `export * from './Button';`,
      },
      "/src/components/ui/Button.jsx": {
        code: `export function Button() { return <button>Click</button>; }`,
      },
    };

    const errors = validateProjectSyntax(brokenFiles);
    const messages = errors.map((e) => e.message);

    expect(messages.some((m) => m.includes('Unresolved relative import "./components/MissingModal"'))).toBe(true);
    expect(messages.some((m) => m.includes('Missing default export in "/src/components/Header.jsx"'))).toBe(true);
    expect(messages.some((m) => m.includes('"/src/components/Header.jsx" does not export "NonExistentBadge"'))).toBe(true);
    // Transitive `export * from './Button'` via `/src/components/ui/index.js` must resolve cleanly
    expect(messages.some((m) => m.includes("Button"))).toBe(false);
  });

  it("rejects partial stream recovery when /src/App.jsx or imported components are missing", () => {
    // Reproduces the truncated stream fragment saved in Aether Research Agent
    const truncatedUtilityOnly = {
      "/src/index.css": { code: '@import "tailwindcss"; :root { --background: #FAF8F5; }' },
      "/src/lib/sound.js": { code: "export function playTone() {}" },
      "/src/lib/utils.js": { code: "export function cn(...args) { return args.join(' '); }" },
      "/src/data/mockData.js": { code: "export const RESEARCH_REPORTS = [\n  {\n    id: '1',\n    sources: [\n      { id" },
    };
    expect(
      canAcceptPartialLlmFiles(truncatedUtilityOnly, {
        hasExistingWorkspaceFiles: false,
        isFixRequest: false,
        isPythonIntent: false,
      })
    ).toBe(false);

    // Rejects when /src/App.jsx imports a sibling component that hasn't streamed yet
    const appWithMissingChild = {
      "/src/App.jsx": {
        code: `import React from 'react';\nimport ResearchFeed from './components/ResearchFeed';\nexport default function App() { return <main className="p-6"><ResearchFeed /></main>; }`,
      },
    };
    expect(canAcceptPartialLlmFiles(appWithMissingChild)).toBe(false);

    // Accepts when /src/App.jsx and imported siblings are complete even if backend dropped later
    const completeFrontendOnly = {
      "/src/App.jsx": {
        code: `import React from 'react';\nimport ResearchFeed from './components/ResearchFeed';\nexport default function App() { return <main className="min-h-screen p-6"><ResearchFeed /></main>; }`,
      },
      "/src/components/ResearchFeed.jsx": {
        code: `export default function ResearchFeed() { return <section className="space-y-4"><h2>Synthesis</h2></section>; }`,
      },
    };
    expect(canAcceptPartialLlmFiles(completeFrontendOnly)).toBe(true);
  });

  it("repairs truncated object keys inside mockData arrays without leaving `{ id }` ReferenceErrors and uses safe string categories", () => {
    const truncatedNested = `export const REPORTS = [\n  {\n    id: 'rep-1',\n    sources: [\n      { id`;
    const repairedNested = repairTruncatedCode(truncatedNested, "/src/data/mockData.js");
    expect(isJsSyntaxValid(repairedNested, "/src/data/mockData.js")).toBe(true);
    expect(repairedNested).not.toMatch(/\{\s*id\s*\}/);

    const truncatedTrailingProp = `export const REPORTS = [\n  { id: '1', url`;
    const repairedTrailing = repairTruncatedCode(truncatedTrailingProp, "/src/data/mockData.js");
    expect(isJsSyntaxValid(repairedTrailing, "/src/data/mockData.js")).toBe(true);
    expect(repairedTrailing).not.toContain("url");

    const { files } = ensureStandardFiles(
      {
        "/src/App.jsx": { code: `import { CATEGORIES } from './data/mockData';\nexport default function App() { return <div>{CATEGORIES.map(c => <span key={c}>{c}</span>)}</div>; }` },
        "/src/data/mockData.js": { code: `export const ITEMS = [];` },
      },
      {},
      "Research Hub"
    );
    expect(files["/src/data/mockData.js"].code).toContain("export const CATEGORIES = [");
    expect(files["/src/data/mockData.js"].code).not.toContain("Cyberpunk");

    const stubbed = ensureStandardFiles({}, {}, "Empty Fallback");
    expect(isEmergencyFallbackAppStub(stubbed.files["/src/App.jsx"].code)).toBe(true);
  });
});
