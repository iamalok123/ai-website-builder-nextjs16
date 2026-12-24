import { describe, it, expect, vi } from "vitest";
import * as babelParser from "@babel/parser";
import {
    DEFAULT_SYSTEM_PROMPT,
    getImproveSystemPrompt,
    getSystemPrompt,
    synthesizeDomainBlueprint,
} from "@/lib/ai-prompts";
import {
    DESIGN_REGISTRY_CATALOG,
    findRegistryComponentByImportPath,
    getRegistryCatalogSummary,
    retrieveRegistrySnippets,
} from "@/lib/design-registry";
import {
    buildGoogleFontsStylesheetUrl,
    formatDesignSpecForPrompt,
    generateDesignSpec,
    type DesignSpec,
} from "@/lib/design-architect";
import { validateAndHydrateDesignFiles } from "@/lib/design-validator";
import { normalizeCssForTailwindV4 } from "@/lib/e2b-scripts";
import { runGeminiVisualAudit } from "@/lib/visual-audit";
import type { GeminiModelsClient } from "@/lib/gemini-client";
import type { Message } from "@/types/workspace";

const SAMPLE_LIGHT_SPEC: DesignSpec = {
    themeMode: "light",
    aestheticDirection: "Warm Editorial Linen & Crisp Ink",
    layoutArchetype: "Asymmetric editorial split hero + filterable bento catalog",
    palette: {
        bg: "#FAF8F5",
        surface: "#FFFFFF",
        surfaceElevated: "#F2EFE9",
        ink: "#161513",
        muted: "#64605A",
        accent: "#C2410C",
        accentForeground: "#FFFFFF",
        border: "#E6E1D8",
    },
    typography: {
        displayFont: "Fraunces",
        bodyFont: "Plus Jakarta Sans",
        monoFont: "JetBrains Mono",
    },
    sectionStructure: [
        "Sticky minimal top navigation with category switcher",
        "Split editorial hero with curated seasonal collection card",
        "Interactive Bento Feature Grid & sortable catalog",
    ],
    recommendedRegistryIds: ["button", "card", "bento-grid", "sheet"],
    placementRules: [
        "Keep max-w-7xl container horizontal padding consistent across header and body",
        "Ensure zero horizontal overflow at 375px mobile width",
    ],
};

describe("Zephyre Design Intelligence System", () => {
    it("removes forced dark-neon boilerplate from prompts while preserving custom CSS token & alignment rules", () => {
        for (const text of [
            DEFAULT_SYSTEM_PROMPT,
            getImproveSystemPrompt("react-node", false),
            synthesizeDomainBlueprint("Build a SaaS dashboard"),
            synthesizeDomainBlueprint("Build a tic-tac-toe game"),
        ]) {
            expect(text).not.toContain("#09090b");
            expect(text).not.toContain("#0e0e14");
            expect(text).not.toContain("bg-slate-900/70");
            expect(text).not.toContain("ambient atmospheric glow halos");
            expect(text).not.toContain("Radial blur halos");
        }

        expect(DEFAULT_SYSTEM_PROMPT).toContain("--background");
        expect(DEFAULT_SYSTEM_PROMPT).toContain("--accent");
        expect(DEFAULT_SYSTEM_PROMPT).toContain("fonts.googleapis.com");
        expect(DEFAULT_SYSTEM_PROMPT).toContain("375px");

        const msgs: Message[] = [{ role: "user", content: "Build a botanical coffee shop" }];
        expect(getSystemPrompt(msgs)).toBe(DEFAULT_SYSTEM_PROMPT);
        const withGuidance = getSystemPrompt(msgs, null, "=== CUSTOM DESIGN ===");
        expect(withGuidance).toContain(DEFAULT_SYSTEM_PROMPT);
        expect(withGuidance).toContain("=== CUSTOM DESIGN ===");
    });

    it("provides valid Babel-parseable React 19 curated components with zero hardcoded dark-slate bias", () => {
        expect(DESIGN_REGISTRY_CATALOG.length).toBeGreaterThanOrEqual(12);
        const summary = getRegistryCatalogSummary();
        expect(summary).toContain("button");
        expect(summary).toContain("bento-grid");

        for (const entry of DESIGN_REGISTRY_CATALOG) {
            expect(() =>
                babelParser.parse(entry.code, {
                    sourceType: "module",
                    plugins: ["jsx"],
                })
            ).not.toThrow();
            expect(entry.code).not.toContain("#09090b");
            expect(entry.code).not.toContain("bg-slate-900");
            expect(entry.code).not.toMatch(/(?:bg|text|border|ring)-\[var\(--/);
            expect(entry.code).toContain("../../lib/utils");
            if (entry.category === "primitive" || entry.category === "layout") {
                expect(entry.code).toContain("border-border");
            }
        }

        const picked = retrieveRegistrySnippets(["button", "button", "bento-grid", "unknown-id"], 5);
        expect(picked.map((p) => p.id)).toEqual(["button", "bento-grid"]);

        expect(findRegistryComponentByImportPath("@/components/ui/dialog")?.id).toBe("dialog");
        expect(findRegistryComponentByImportPath("../motion/marquee.jsx")?.id).toBe("marquee");
        expect(findRegistryComponentByImportPath("./components/ui/Button")?.id).toBe("button");
    });

    it("plans bespoke DesignSpec via lightweight Gemini model and gracefully degrades on invalid output", async () => {
        const mockClient: GeminiModelsClient = {
            generateContentStream: vi.fn(),
            generateContent: vi.fn(async () => ({
                text: JSON.stringify(SAMPLE_LIGHT_SPEC),
                candidates: [{ finishReason: "STOP" }],
            })) as unknown as GeminiModelsClient["generateContent"],
        };

        const spec = await generateDesignSpec({
            client: mockClient,
            prompt: "Design an independent specialty coffee roastery subscription storefront",
        });

        expect(spec).not.toBeNull();
        expect(spec?.themeMode).toBe("light");
        expect(spec?.typography.displayFont).toBe("Fraunces");

        const fontHref = buildGoogleFontsStylesheetUrl(spec!.typography);
        expect(fontHref).toContain("Fraunces");
        expect(fontHref).toContain("Plus+Jakarta+Sans");

        const promptBlock = formatDesignSpecForPrompt(spec!);
        expect(promptBlock).toContain("--background: #FAF8F5;");
        expect(promptBlock).toContain("--color-border: var(--border);");
        expect(promptBlock).toContain('"Fraunces", Georgia');
        // Only blocks the starter kit lacks are pasted in; stock blocks made every app look alike.
        expect(promptBlock).toContain("/src/components/ui/sheet.jsx");
        expect(promptBlock).not.toContain("/src/components/ui/button.jsx");
        expect(promptBlock).not.toContain("bento-grid.jsx");

        // Graceful silent fallback when model fails or returns malformed payload
        const failingClient: GeminiModelsClient = {
            generateContentStream: vi.fn(),
            generateContent: vi.fn(async () => {
                throw new Error("503 overloaded");
            }),
        };
        const degraded = await generateDesignSpec({
            client: failingClient,
            prompt: "Build a CRM app",
        });
        expect(degraded).toBeNull();
    });

    it("hydrates missing registry components, rewrites @/ aliases, normalizes CSS import order, and enforces viewport & fonts", () => {
        const rawCss = `@import "tailwindcss";\n@import url("https://fonts.googleapis.com/css2?family=Inter:wght@400;600&display=swap");\n:root { --bg: #FAF8F5; --ink: #161513; }`;
        const normalizedCss = normalizeCssForTailwindV4(rawCss);
        expect(normalizedCss.indexOf('@import url("https://fonts.googleapis.com')).toBeLessThan(
            normalizedCss.indexOf('@import "tailwindcss";')
        );

        const validated = validateAndHydrateDesignFiles(
            {
                "/index.html": {
                    code: `<!DOCTYPE html><html><head><title>Cafe</title><script src="https://cdn.tailwindcss.com"></script></head><body><div id="root"></div></body></html>`,
                },
                "/src/index.css": {
                    code: `:root { --bg: #FAF8F5; --ink: #161513; --accent: #C2410C; --surface: #FFFFFF; --border: #E6E1D8; }`,
                },
                "/src/App.jsx": {
                    code: `import React from "react";
import { Button } from "@/components/ui/button";
import { BentoGrid, BentoCard } from "./components/motion/bento-grid";
import { cn } from "@/lib/utils";
export default function App() {
  return <div className={cn("p-4")}><BentoGrid><BentoCard title="Origin" /></BentoGrid><Button>Order</Button></div>;
}`,
                },
            },
            SAMPLE_LIGHT_SPEC
        );

        expect(validated["/index.html"].code).not.toContain("cdn.tailwindcss.com");
        expect(validated["/index.html"].code).toContain('name="viewport"');
        expect(validated["/index.html"].code).toContain("fonts.googleapis.com/css2?family=Fraunces");

        expect(validated["/src/index.css"].code).toContain('@import "tailwindcss";');
        expect(validated["/src/index.css"].code).toContain("--color-border: var(--border");
        expect(validated["/src/index.css"].code).toContain("background-color: var(--bg);");

        expect(validated["/src/components/ui/button.jsx"]?.code).toContain("export function Button");
        expect(validated["/src/components/motion/bento-grid.jsx"]?.code).toContain("export function BentoGrid");
        expect(validated["/src/App.jsx"].code).toContain('"./components/ui/button.jsx"');
        expect(validated["/src/App.jsx"].code).toContain('"./lib/utils.js"');
        expect(validated["/src/App.jsx"].code).not.toContain("@/components/");
    });

    it("combines Gemini Vision critique with deterministic Chromium overflow & broken-image telemetry", async () => {
        const mockVisionClient: GeminiModelsClient = {
            generateContentStream: vi.fn(),
            generateContent: vi.fn(async () => ({
                text: JSON.stringify({
                    clean: true,
                    summary: "Looks clean overall.",
                    issues: [],
                    surgicalFixPrompt: "",
                }),
                candidates: [{ finishReason: "STOP" }],
            })) as unknown as GeminiModelsClient["generateContent"],
        };

        const resultWithOverflow = await runGeminiVisualAudit({
            client: mockVisionClient,
            screenshot: {
                desktopBase64: "ZGVza3RvcA==",
                mobileBase64: "bW9iaWxl",
                mimeType: "image/jpeg",
                metrics: {
                    desktopWidth: 1440,
                    desktopScrollWidth: 1440,
                    desktopOverflowPx: 0,
                    mobileWidth: 375,
                    mobileScrollWidth: 440,
                    mobileOverflowPx: 65,
                    emptyRoot: false,
                    brokenImageCount: 1,
                    bodyBg: "rgb(250, 248, 245)",
                    bodyColor: "rgb(22, 21, 19)",
                    h1FontSize: "48px",
                    consoleErrors: [],
                },
            },
            filePaths: ["/src/App.jsx", "/src/components/Hero.jsx"],
        });

        expect(resultWithOverflow.clean).toBe(false);
        expect(resultWithOverflow.issues.some((i) => i.includes("65px"))).toBe(true);
        expect(resultWithOverflow.issues.some((i) => i.includes("1 image"))).toBe(true);
        expect(resultWithOverflow.surgicalFixPrompt).toContain("overflows horizontally by 65px");

        const resultClean = await runGeminiVisualAudit({
            client: mockVisionClient,
            screenshot: {
                desktopBase64: "ZGVza3RvcA==",
                mobileBase64: "bW9iaWxl",
                mimeType: "image/jpeg",
                metrics: {
                    desktopWidth: 1440,
                    desktopScrollWidth: 1440,
                    desktopOverflowPx: 0,
                    mobileWidth: 375,
                    mobileScrollWidth: 375,
                    mobileOverflowPx: 0,
                    emptyRoot: false,
                    brokenImageCount: 0,
                    bodyBg: "rgb(250, 248, 245)",
                    bodyColor: "rgb(22, 21, 19)",
                    h1FontSize: "48px",
                    consoleErrors: [],
                },
            },
        });

        expect(resultClean.clean).toBe(true);
        expect(resultClean.issues).toHaveLength(0);
    });

    it("hydrates registry components cleanly, deduplicates @/ rewrites, and declares imported UI packages in package.json", () => {
        const files = {
            "/package.json": {
                code: JSON.stringify({
                    name: "zephyre-app",
                    type: "module",
                    dependencies: { react: "^19.0.0", "react-dom": "^19.0.0" },
                }),
            },
            "/src/App.jsx": {
                code: `
import { motion } from "motion/react";
import * as DialogPrimitive from "@radix-ui/react-dialog";
import { BentoGrid } from "@/components/motion/bento-grid";
import { cn } from "@/lib/utils";
import { cn as cnDup } from "@/lib/utils";

export default function App() {
    return (
        <DialogPrimitive.Root>
            <motion.div><BentoGrid className={cn("p-4", cnDup("rounded"))} /></motion.div>
        </DialogPrimitive.Root>
    );
}
                `.trim(),
            },
        };

        const hydrated = validateAndHydrateDesignFiles(files, SAMPLE_LIGHT_SPEC);
        expect(hydrated["/src/components/motion/bento-grid.jsx"]?.code).toContain("export function BentoGrid");
        expect(hydrated["/src/App.jsx"].code).toContain("./components/motion/bento-grid.jsx");
        expect(hydrated["/src/App.jsx"].code).not.toContain('"././');
        expect(hydrated["/src/App.jsx"].code).not.toContain("@/lib/utils");

        const updatedPkg = JSON.parse(hydrated["/package.json"].code);
        expect(updatedPkg.dependencies.motion).toBeDefined();
        expect(updatedPkg.dependencies["@radix-ui/react-dialog"]).toBeDefined();
    });
});
