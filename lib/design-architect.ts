import { z } from "zod";
import { jsonrepair } from "jsonrepair";
import {
    DEFAULT_ARCHITECT_GEMINI_MODEL,
    generateGeminiContentWithFallback,
    type GeminiModelsClient,
} from "@/lib/gemini-client";
import { contrast, ensureContrast, luminance, mix } from "@/lib/color-contrast";
import { retrieveRegistrySnippets } from "@/lib/design-registry";
import { formatPhotosForPrompt, matchPhotoTopics, PHOTO_TOPICS } from "@/lib/photo-library";
import { STARTER_KIT_FILES } from "@/lib/starter-kit";

const HEX_COLOR_REGEX = /^#(?:[0-9a-fA-F]{3}|[0-9a-fA-F]{6})$/;

const SERIF_FONTS = [
    "Fraunces", "Newsreader", "Instrument Serif", "Playfair Display", "Cormorant Garamond", "DM Serif Display",
    "Source Serif 4", "Literata", "Lora", "Libre Caslon Text", "Young Serif", "Gloock", "Bodoni Moda",
    "Zilla Slab", "Roboto Slab", "IBM Plex Serif",
];
const SANS_FONTS = [
    "Bricolage Grotesque", "Space Grotesk", "Syne", "Unbounded", "Archivo", "Archivo Black", "Anton", "Bebas Neue",
    "Oswald", "Barlow Condensed", "Big Shoulders Display", "Familjen Grotesk", "Schibsted Grotesk",
    "Hanken Grotesk", "Manrope", "Outfit", "Sora", "Urbanist", "Figtree", "Onest", "Albert Sans",
    "Instrument Sans", "Geist", "Inter", "Inter Tight", "DM Sans", "Work Sans", "Public Sans", "IBM Plex Sans",
    "Karla", "Rubik", "Nunito", "Nunito Sans", "Fredoka", "Baloo 2", "Epilogue", "Red Hat Display",
    "Plus Jakarta Sans", "Chivo", "Poppins", "Lexend",
];
const MONO_FONTS = [
    "JetBrains Mono", "IBM Plex Mono", "DM Mono", "Geist Mono", "Space Mono", "Spline Sans Mono", "Martian Mono",
];

/** The registry blocks the starter kit does not already cover. */
const EXTRA_COMPONENT_IDS = ["sheet", "dropdown-menu", "animated-number-ticker"];

const RADII = { none: 0, small: 4, medium: 8, large: 14 } as const;

const hexColor = z.string().regex(HEX_COLOR_REGEX);
/** A long answer is trimmed instead of losing the whole design. */
const text = (max: number) => z.string().min(3).transform((value) => value.slice(0, max));
const list = (maxItems: number, maxChars: number) =>
    z.array(text(maxChars)).transform((items) => items.slice(0, maxItems));

const PaletteSchema = z.object({
    bg: hexColor,
    surface: hexColor,
    surfaceElevated: hexColor.optional(),
    ink: hexColor,
    muted: hexColor,
    accent: hexColor,
    accentForeground: hexColor.optional(),
    border: hexColor,
});
type Palette = z.infer<typeof PaletteSchema>;

export const DesignSpecSchema = z.object({
    themeMode: z.enum(["light", "dark"]),
    surface: z.enum(["site", "catalogue", "app", "game"]).optional().catch(undefined),
    aestheticDirection: text(200),
    layoutArchetype: text(300),
    firstScreen: text(500).optional().catch(undefined),
    signature: text(400).optional().catch(undefined),
    palette: PaletteSchema,
    alternatePalette: PaletteSchema.optional().catch(undefined),
    typography: z.object({
        displayFont: z.string().min(2).max(60),
        bodyFont: z.string().min(2).max(60),
        monoFont: z.string().min(2).max(60).optional().catch(undefined),
    }),
    radius: z.enum(["none", "small", "medium", "large"]).optional().catch(undefined),
    voice: text(300).optional().catch(undefined),
    photoTopics: z.array(z.enum(PHOTO_TOPICS)).max(3).optional().catch(undefined),
    sectionStructure: list(7, 240).refine((items) => items.length >= 2),
    recommendedRegistryIds: z.array(z.string().min(1).max(48)).optional().catch([]),
    placementRules: list(5, 240).refine((items) => items.length >= 1),
});

export type DesignSpec = z.infer<typeof DesignSpecSchema>;

/**
 * Formats selected Google Fonts into a clean Google Fonts CSS2 stylesheet href.
 */
export function buildGoogleFontsStylesheetUrl(
    typography: DesignSpec["typography"]
): string | null {
    const families = Array.from(
        new Set(
            [typography.displayFont, typography.bodyFont, typography.monoFont]
                .map((f) => f?.trim())
                .filter((f): f is string => Boolean(f && f.length >= 2))
        )
    ).slice(0, 3);

    if (families.length === 0) return null;

    const query = families
        .map((family) => {
            const cleanName = family.replace(/["']/g, "").trim().replace(/\s+/g, "+");
            return `family=${encodeURIComponent(cleanName).replace(/%2B/g, "+")}:wght@400;500;600;700`;
        })
        .join("&");

    return `https://fonts.googleapis.com/css2?${query}&display=swap`;
}

/**
 * Runs a single fast structured Design Architect pass before code generation so each prompt
 * receives a bespoke domain palette, font pairing, non-generic layout architecture,
 * and curated UI registry primitives without hardcoded defaults or blocking fallbacks.
 */
export async function generateDesignSpec(options: {
    client: GeminiModelsClient;
    prompt: string;
    preferredModel?: string;
    externalSignal?: AbortSignal;
    timeoutMs?: number;
}): Promise<DesignSpec | null> {
    const {
        client,
        prompt,
        preferredModel = process.env.GEMINI_ARCHITECT_MODEL || DEFAULT_ARCHITECT_GEMINI_MODEL,
        externalSignal,
        timeoutMs = 15_000,
    } = options;

    const trimmedPrompt = prompt.trim();
    if (!trimmedPrompt || externalSignal?.aborted) {
        return null;
    }

    const architectPrompt = `You are the design director for a web app that another engineer will build from your brief. Give it an identity that could only belong to this product.

User request:
${trimmedPrompt.slice(0, 1800)}

HOW TO DECIDE
1. If the request names a style, colour, font, brand or reference, follow it exactly. It beats everything below.
2. Picture the real place, printed matter or object this subject comes from (a recipe card index, a departure board, a seed packet, a bank ledger, a gallery wall label, a workshop manual). Take the type, colour, spacing and one memorable device from it.
3. Choose light or dark by where and when people use it: reading, shopping, planning and office work are normally light; cinema, music, night use, games and monitoring may be dark.
4. Reject your first idea if it would suit any other product equally well.
5. For software, finance and business products do NOT use terminals, ledgers, blueprints, cockpits or data centres as the reference; every machine-made design does. Look at who buys it and what their day is like, and show the product itself (a real-looking report, invoice or chart built in HTML) as the main picture.

COLOUR: a background with a slight temperature that fits the subject, or plain white, or a confident full colour. Not every product is cream with terracotta: use it only when the subject is warm and handmade. One accent, used rarely. No purple-to-blue gradients, no neon on slate, no bluish black.
TYPE: the pairing carries most of the identity, so pick for character and do not default to Inter or Fraunces.
- Serif display: ${SERIF_FONTS.join(", ")}
- Sans: ${SANS_FONTS.join(", ")}
- Mono, never for headings, menus, buttons or sentences, only for numbers, codes, times or measurements: ${MONO_FONTS.join(", ")}
Use only these fonts. Editorial, food, culture and hospitality suit a serif display with a plain sans body; tools and finance suit one good sans in two weights; sport, events and streetwear suit condensed or heavy display type.
LAYOUT: say what sits where, on which side, how large, and what breaks the grid. Avoid the centred headline with two buttons above three equal cards, and side columns that end long before the content beside them.
DO NOT ASK FOR: labels, badges, edition numbers or dates above the headline; part of a headline in italic or another colour; uppercase letter-spaced captions; ribbons or tags over photos; fake system read-outs such as SYS.STATUS or latency figures; ticker strips; invented heritage, addresses, statistics or quotes. The signature device must be a layout, type or drawing idea, not a sticker.

Return ONLY this JSON (hex colours as #RRGGBB, text in plain English):
{
  "themeMode": "light" | "dark",
  "surface": "site" (persuades or informs) | "catalogue" (browse a collection, open an item) | "app" (people do work in it) | "game",
  "aestheticDirection": "<5-12 words naming the look, e.g. 'Archival recipe index with hairline rules'>",
  "layoutArchetype": "<one sentence on the overall page structure>",
  "firstScreen": "<exactly what is visible before scrolling at 1280px, then how it rearranges at 375px>",
  "signature": "<the one device people will remember and where it repeats>",
  "palette": { "bg": "", "surface": "", "surfaceElevated": "", "ink": "", "muted": "", "accent": "", "accentForeground": "", "border": "" },
  "alternatePalette": { same keys, the same identity in the opposite light/dark mode },
  "typography": { "displayFont": "", "bodyFont": "", "monoFont": "<or leave out>" },
  "radius": "none" | "small" | "medium" | "large",
  "voice": "<how the text sounds, with one example headline of at most 8 words>",
  "photoTopics": [<0 to 3 of ${PHOTO_TOPICS.map((t) => `"${t}"`).join(", ")}; [] when photos would not help>],
  "sectionStructure": ["<3 to 6 pages or sections in order, each with its layout, no two alike>"],
  "recommendedRegistryIds": [<0 to 2 of "sheet" (side drawer such as a cart), "dropdown-menu", "animated-number-ticker">],
  "placementRules": ["<2 to 4 concrete rules on spacing, alignment and mobile behaviour>"]
}`;

    try {
        const result = await generateGeminiContentWithFallback({
            usageStage: "architect",
            client,
            preferredModel,
            contents: [{ role: "user", parts: [{ text: architectPrompt }] }],
            config: {
                temperature: 0.9,
                maxOutputTokens: 3000,
                responseMimeType: "application/json",
            },
            externalSignal,
            timeoutMs,
            retryDelayMs: 0,
        });

        const raw = result?.text?.trim();
        if (!raw) return null;

        const cleaned = raw
            .replace(/^```(?:json)?\s*/i, "")
            .replace(/\s*```$/i, "")
            .trim();

        let parsedJson: unknown;
        try {
            parsedJson = JSON.parse(cleaned);
        } catch {
            parsedJson = JSON.parse(jsonrepair(cleaned));
        }

        const validated = DesignSpecSchema.safeParse(parsedJson);
        if (!validated.success) {
            console.warn("[design-architect] Unusable design:", validated.error.issues[0]);
            return null;
        }

        return validated.data;
    } catch (err) {
        console.warn("[design-architect] Lightweight planning skipped:", err);
        return null;
    }
}

function fontStack(font: string, kind: "display" | "body" | "mono"): string {
    const name = font.replace(/["']/g, "").trim();
    if (kind === "mono" || MONO_FONTS.includes(name)) return `"${name}", ui-monospace, monospace`;
    return SERIF_FONTS.includes(name)
        ? `"${name}", Georgia, "Times New Roman", serif`
        : `"${name}", system-ui, sans-serif`;
}

/** Google rejects a stylesheet that asks for a family it does not have, so unknown names are swapped. */
function safeTypography(typography: DesignSpec["typography"]): DesignSpec["typography"] {
    const known = new Set([...SERIF_FONTS, ...SANS_FONTS, ...MONO_FONTS]);
    const pick = (name: string, fallback: string) => {
        const clean = name.replace(/["']/g, "").trim();
        return known.has(clean) ? clean : fallback;
    };
    return {
        displayFont: pick(typography.displayFont, "Bricolage Grotesque"),
        bodyFont: pick(typography.bodyFont, "Instrument Sans"),
        ...(typography.monoFont ? { monoFont: pick(typography.monoFont, "IBM Plex Mono") } : {}),
    };
}

type FullPalette = Required<Palette>;

/** Fixes whatever would be hard to read and leaves the rest of the palette as chosen. */
function readable(palette: Palette): FullPalette {
    const surfaceElevated = palette.surfaceElevated ?? mix(palette.surface, palette.ink, 0.05);
    const backgrounds = [palette.bg, palette.surface, surfaceElevated];
    const accent = ensureContrast(palette.accent, [palette.bg, palette.surface], 3);
    const onAccent = [palette.accentForeground, "#ffffff", "#111111"].filter((c): c is string => Boolean(c));
    return {
        ...palette,
        surfaceElevated,
        ink: ensureContrast(palette.ink, backgrounds, 7),
        muted: ensureContrast(palette.muted, backgrounds, 4.5),
        accent,
        accentForeground:
            onAccent.find((c) => contrast(c, accent) >= 4.5) ??
            onAccent.reduce((best, c) => (contrast(c, accent) > contrast(best, accent) ? c : best)),
    };
}

/** Builds the opposite mode from the chosen palette when the planner left it out. */
function oppositePalette(palette: Palette, mode: "light" | "dark"): Palette {
    if (mode === "light") {
        let bg = mix(palette.ink, "#000000", 0.45);
        // A pale ink would give a mid-grey page that no text colour reads well on.
        while (luminance(bg) > 0.015) bg = mix(bg, "#000000", 0.25);
        const ink = mix(palette.bg, "#ffffff", 0.15);
        return {
            bg,
            surface: mix(bg, ink, 0.05),
            surfaceElevated: mix(bg, ink, 0.1),
            ink,
            muted: mix(ink, bg, 0.35),
            accent: palette.accent,
            border: mix(bg, ink, 0.17),
        };
    }
    const bg = mix("#ffffff", palette.accent, 0.03);
    const ink = mix(palette.bg, "#000000", 0.1);
    return {
        bg,
        surface: "#ffffff",
        surfaceElevated: mix(bg, ink, 0.06),
        ink,
        muted: mix(ink, bg, 0.35),
        accent: palette.accent,
        border: mix(bg, ink, 0.15),
    };
}

/** The two palettes in the order the stylesheet needs them. */
export function resolvePalettes(spec: DesignSpec): { light: FullPalette; dark: FullPalette } {
    const main = readable(spec.palette);
    const givenAlternate = spec.alternatePalette;
    // An "alternate" that is not really the other mode is replaced.
    const isOpposite =
        givenAlternate &&
        contrast(givenAlternate.bg, "#000000") > contrast(givenAlternate.bg, "#ffffff") === (spec.themeMode === "dark");
    const other = readable(isOpposite ? givenAlternate : oppositePalette(spec.palette, spec.themeMode));
    return spec.themeMode === "light" ? { light: main, dark: other } : { light: other, dark: main };
}

const tokenLines = (p: FullPalette) =>
    `  --background: ${p.bg};
  --foreground: ${p.ink};
  --card: ${p.surface};
  --card-foreground: ${p.ink};
  --muted: ${p.surfaceElevated};
  --muted-foreground: ${p.muted};
  --accent: ${p.accent};
  --accent-foreground: ${p.accentForeground};
  --border: ${p.border};`;

/** The `.dark` rule on its own, for stylesheets that came back without one. */
export function buildDarkTokensCss(spec: DesignSpec): string {
    return `.dark {\n  color-scheme: dark;\n${tokenLines(resolvePalettes(spec).dark)}\n}`;
}

export function buildDesignCss(spec: DesignSpec): string {
    const { light, dark } = resolvePalettes(spec);
    const type = safeTypography(spec.typography);
    const radius = RADII[spec.radius ?? "medium"];
    return `@import "tailwindcss";
@custom-variant dark (&:where(.dark, .dark *));

:root {
  color-scheme: light;
${tokenLines(light)}
}

.dark {
  color-scheme: dark;
${tokenLines(dark)}
}

@theme inline {
  --font-display: ${fontStack(type.displayFont, "display")};
  --font-sans: ${fontStack(type.bodyFont, "body")};${type.monoFont ? `\n  --font-mono: ${fontStack(type.monoFont, "mono")};` : ""}
  --radius-sm: ${Math.round(radius * 0.5)}px;
  --radius-md: ${Math.round(radius * 0.75)}px;
  --radius-lg: ${radius}px;
  --radius-xl: ${Math.round(radius * 1.4)}px;
  --radius-2xl: ${Math.round(radius * 1.8)}px;
  --color-background: var(--background);
  --color-foreground: var(--foreground);
  --color-card: var(--card);
  --color-card-foreground: var(--card-foreground);
  --color-muted: var(--muted);
  --color-muted-foreground: var(--muted-foreground);
  --color-accent: var(--accent);
  --color-accent-foreground: var(--accent-foreground);
  --color-border: var(--border);
}

@layer base {
  body {
    background: var(--background);
    color: var(--foreground);
    font-family: ${fontStack(type.bodyFont, "body")};
    overflow-wrap: break-word;
    -webkit-font-smoothing: antialiased;
  }
  h1, h2, h3 { font-family: ${fontStack(type.displayFont, "display")}; text-wrap: balance; }
  p { text-wrap: pretty; }
  /* Lets columns shrink to the screen, so a wide table scrolls in its own box, not the page. */
  :where(.grid > *, .flex > :is(main, section, article, aside)) { min-width: 0; }
  @media (prefers-reduced-motion: no-preference) { html { scroll-behavior: smooth; } }
}`;
}

/** Turns the planned design into the brief the code model builds from. */
export function formatDesignSpecForPrompt(spec: DesignSpec): string {
    const fontsHref = buildGoogleFontsStylesheetUrl(safeTypography(spec.typography));
    const { light, dark } = resolvePalettes(spec);
    const accentIsText = [light, dark].every((p) => contrast(p.accent, p.bg) >= 4.5);
    const snippets = retrieveRegistrySnippets(
        (spec.recommendedRegistryIds ?? []).filter((id) => EXTRA_COMPONENT_IDS.includes(id)),
        2
    ).filter((entry) => !(entry.filePath in STARTER_KIT_FILES));

    const parts = [
        `=== DESIGN BRIEF FOR THIS BUILD (follow it; the user's own wishes win over it) ===
- Look: ${spec.aestheticDirection}
- Structure: ${spec.layoutArchetype}`,
        spec.firstScreen ? `- First screen: ${spec.firstScreen}` : "",
        spec.signature ? `- Signature device: ${spec.signature}` : "",
        spec.voice ? `- Voice of the text: ${spec.voice}` : "",
        `- Opens in ${spec.themeMode} mode: ${spec.themeMode === "dark" ? 'put class="dark" on <html> and render' : "render"} <ThemeToggle defaultTheme="${spec.themeMode}" />.
- Accent colour: ${accentIsText ? "fine for text and fills." : "for fills, icons, rules and text of 24px or more; small text in this colour is too faint."}
- Fonts link for /index.html <head>: ${fontsHref}
- Pages and sections:
${spec.sectionStructure.map((s, i) => `  ${i + 1}. ${s}`).join("\n")}
- Placement:
${spec.placementRules.map((r) => `  - ${r}`).join("\n")}
- /src/index.css starts with exactly this (contrast is already checked); add app-specific rules below it:
\`\`\`css
${buildDesignCss(spec)}
\`\`\``,
        snippets.length > 0
            ? `EXTRA COMPONENTS (import them from these paths; they are added for you, do not output them):\n${snippets
                  .map((entry) => `--- ${entry.filePath} (exports: ${entry.exports.join(", ")}) ---\n${entry.code.trimEnd()}`)
                  .join("\n\n")}`
            : "",
        formatPhotosForPrompt(spec.photoTopics ?? []),
        // Last on purpose: models follow the end of a long prompt most closely.
        `FINAL CHECK, before writing each page:
- The h1 is the first text of the page's content, in one colour and one style. Nothing sits above it.
- /src/data/seed.json is written, filled and matches the fields the code reads.
- Buttons, menus, headings and labels are in sentence case ("Book a demo", not "DEPLOY_NOW" or "BOOK DEMO"). No letter-spaced or CODE_STYLE labels, no tags laid over photos, no invented years, addresses, numbers or quotes.
- At 375px every item still shows its name and main action; shrink or restack the rest, never hide the name.
- Totals, streaks, percentages and charts are computed from the records, and the records include enough past activity (dates relative to today) to look used.
- Item, article and product pages have their own address through the router, and list items are Links to them.
- Text comes in the language of the request. Interface words are plain ("Search recipes", "Serves 4", "2 h 15 min").`,
    ];
    return parts.filter(Boolean).join("\n");
}

/** Photos to offer when there is no design brief, for example on a follow-up that asks for pictures. */
export function photoGuidanceFor(request: string): string {
    return formatPhotosForPrompt(matchPhotoTopics(request, 2));
}
