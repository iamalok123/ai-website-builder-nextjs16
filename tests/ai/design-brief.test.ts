import * as babelParser from "@babel/parser";
import { describe, expect, it } from "vitest";
import { canAcceptPartialLlmFiles } from "@/lib/ai-json-parser";
import { contrast, ensureContrast } from "@/lib/color-contrast";
import { buildDesignCss, DesignSpecSchema, formatDesignSpecForPrompt, resolvePalettes, type DesignSpec } from "@/lib/design-architect";
import { validateAndHydrateDesignFiles } from "@/lib/design-validator";
import { matchPhotoTopics, PHOTO_TOPICS, photoUrls } from "@/lib/photo-library";
import { findMissingSeedData, seedRepairContext } from "@/lib/seed-check";
import { STARTER_KIT_FILES } from "@/lib/starter-kit";

const spec = (over: Partial<DesignSpec> = {}): DesignSpec =>
    DesignSpecSchema.parse({
        themeMode: "light",
        aestheticDirection: "Archival recipe index",
        layoutArchetype: "Index column beside a large photo",
        palette: { bg: "#F7F4EE", surface: "#FFFFFF", ink: "#8A8A8A", muted: "#C9C4BB", accent: "#F2C14E", border: "#DDD6C9" },
        typography: { displayFont: "Newsreader", bodyFont: "Figtree" },
        sectionStructure: ["Index of recipes", "Recipe page"],
        recommendedRegistryIds: [],
        placementRules: ["Rules align to the photo edge"],
        ...over,
    });

describe("design brief", () => {
    it("makes faint colours readable in both modes and keeps good ones", () => {
        for (const themeMode of ["light", "dark"] as const) {
            const { light, dark } = resolvePalettes(spec({ themeMode }));
            for (const p of [light, dark]) {
                for (const bg of [p.bg, p.surface, p.surfaceElevated]) {
                    expect(contrast(p.ink, bg)).toBeGreaterThanOrEqual(7);
                    expect(contrast(p.muted, bg)).toBeGreaterThanOrEqual(4.5);
                }
                expect(contrast(p.accentForeground, p.accent)).toBeGreaterThanOrEqual(4.5);
            }
        }
        expect(ensureContrast("#111111", ["#ffffff"], 7)).toBe("#111111");
    });

    it("replaces an alternate palette that is not really the other mode", () => {
        const base = spec();
        const { dark } = resolvePalettes({ ...base, alternatePalette: base.palette });
        expect(contrast(dark.bg, "#ffffff")).toBeGreaterThan(10);
    });

    it("survives a sloppy planner answer", () => {
        const parsed = spec({ radius: "huge", photoTopics: ["nonsense"], signature: "x".repeat(900) } as unknown as Partial<DesignSpec>);
        expect(parsed.radius).toBeUndefined();
        expect(parsed.photoTopics).toBeUndefined();
        expect(parsed.signature).toHaveLength(400);
    });

    it("writes both colour sets, real fallbacks and swaps fonts Google does not have", () => {
        const css = buildDesignCss(spec({ typography: { displayFont: "Made Up Font", bodyFont: "Figtree" } }));
        expect(css).toMatch(/:root \{[^}]*--background/);
        expect(css).toMatch(/\.dark \{[^}]*--background/);
        expect(css).toContain('"Bricolage Grotesque", system-ui');
        expect(formatDesignSpecForPrompt(spec({ photoTopics: ["food"] }))).toContain("CHECKED PHOTOS");
    });

    it("adds dark colours when the generated stylesheet forgot them", () => {
        const files = { "/src/index.css": { code: '@import "tailwindcss";\n@custom-variant dark (&:where(.dark, .dark *));\n:root { --background: #fff; --foreground: #111; }' } };
        const css = validateAndHydrateDesignFiles(files, spec())["/src/index.css"].code;
        expect(css).toMatch(/\.dark \{\n {2}color-scheme: dark;/);
        const again = validateAndHydrateDesignFiles({ "/src/index.css": { code: css } }, spec())["/src/index.css"].code;
        expect(again.match(/color-scheme: dark/g)).toHaveLength(1);
    });
});

describe("accepting a finished answer", () => {
    const app = (importLine: string) => ({
        "/src/App.jsx": { code: `${importLine}\nexport default function App() {\n  return <main className="p-6"><h1>Ledger</h1><Thing value={1} /></main>;\n}\n` },
    });

    it("knows that registry components are added later", () => {
        const files = app('import { AnimatedNumberTicker as Thing } from "@/components/motion/animated-number-ticker";');
        expect(canAcceptPartialLlmFiles(files)).toBe(true);
    });

    it("leaves a wrong import to the repair step only when nothing was cut off", () => {
        const files = app('import { Thing } from "./components/Thing";');
        expect(canAcceptPartialLlmFiles(files)).toBe(false);
        expect(canAcceptPartialLlmFiles(files, { isFinishedAnswer: true })).toBe(true);
    });

    it("still rejects a finished answer whose App cannot be parsed", () => {
        const files = { "/src/App.jsx": { code: "export default function App() { return (<main><h1>Broken heading that never closes</main>); }" } };
        expect(canAcceptPartialLlmFiles(files, { isFinishedAnswer: true })).toBe(false);
    });
});

describe("starting records", () => {
    const page = { "/src/pages/Home.jsx": { code: 'useEffect(() => { api\n  .list("recipes", { sort: "title" }).then(setRows); }, []);' } };

    it("reports an app that loads records but ships none", () => {
        const issues = findMissingSeedData({ ...page, "/src/data/seed.json": { code: "{}" } });
        expect(issues).toHaveLength(1);
        expect(issues[0].message).toContain('"recipes"');
        expect(seedRepairContext(page)).toContain("/src/pages/Home.jsx");
    });

    it("accepts filled data, apps without data and leaves broken JSON to the syntax check", () => {
        expect(findMissingSeedData({ ...page, "/src/data/seed.json": { code: '{"recipes":[{"id":"1"}]}' } })).toEqual([]);
        expect(findMissingSeedData({ "/src/App.jsx": { code: "export default () => null" } })).toEqual([]);
        expect(findMissingSeedData({ ...page, "/src/data/seed.json": { code: "{" } })).toEqual([]);
    });
});

describe("photo library", () => {
    it("matches the subject and offers nothing for plain tools", () => {
        expect(matchPhotoTopics("Recipe collection site with search")).toContain("food");
        expect(matchPhotoTopics("A landing page for a boutique florist")).toContain("nature");
        expect(matchPhotoTopics("A unit converter")).toEqual([]);
    });

    it("lists each photo once", () => {
        const all = PHOTO_TOPICS.flatMap(photoUrls);
        expect(new Set(all).size).toBe(all.length);
        expect(all.length).toBeGreaterThan(150);
    });
});

describe("starter kit code", () => {
    it("parses", () => {
        for (const [path, code] of Object.entries(STARTER_KIT_FILES)) {
            if (/\.jsx?$/.test(path)) expect(() => babelParser.parse(code, { sourceType: "module", plugins: ["jsx"] }), path).not.toThrow();
        }
    });
});
