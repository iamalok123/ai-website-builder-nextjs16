import { z } from "zod";
import { jsonrepair } from "jsonrepair";
import {
    DEFAULT_ARCHITECT_GEMINI_MODEL,
    generateGeminiContentWithFallback,
    type GeminiModelsClient,
} from "@/lib/gemini-client";
import {
    getRegistryCatalogSummary,
    retrieveRegistrySnippets,
} from "@/lib/design-registry";

const HEX_COLOR_REGEX = /^#(?:[0-9a-fA-F]{3}|[0-9a-fA-F]{6})$/;

export const DesignSpecSchema = z.object({
    themeMode: z.enum(["light", "dark"]),
    aestheticDirection: z.string().min(3).max(200),
    layoutArchetype: z.string().min(3).max(160),
    palette: z.object({
        bg: z.string().regex(HEX_COLOR_REGEX),
        surface: z.string().regex(HEX_COLOR_REGEX),
        surfaceElevated: z.string().regex(HEX_COLOR_REGEX).optional(),
        ink: z.string().regex(HEX_COLOR_REGEX),
        muted: z.string().regex(HEX_COLOR_REGEX),
        accent: z.string().regex(HEX_COLOR_REGEX),
        accentForeground: z.string().regex(HEX_COLOR_REGEX).optional(),
        border: z.string().regex(HEX_COLOR_REGEX),
    }),
    typography: z.object({
        displayFont: z.string().min(2).max(60),
        bodyFont: z.string().min(2).max(60),
        monoFont: z.string().min(2).max(60).optional(),
    }),
    sectionStructure: z.array(z.string().min(3).max(160)).min(2).max(7),
    recommendedRegistryIds: z.array(z.string().min(1).max(48)).max(6),
    placementRules: z.array(z.string().min(3).max(160)).min(2).max(5),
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

    const catalogSummary = getRegistryCatalogSummary();

    const architectPrompt = `You are a Principal Product Designer specifying the visual system and layout blueprint for a web application.
Avoid generic dark-slate neon clichés or recycled centered hero boilerplate. Invent an authentic visual identity crafted specifically for the user's domain (light editorial daylight, crisp warm paper, structured neutral, or rich deep ink ONLY if the domain strongly suits it). Ensure >= 4.5:1 contrast between ink and bg/surface.

User Request:
${trimmedPrompt.slice(0, 1800)}

Available Curated UI Registry Component IDs (pick 3 to 5 most helpful):
${catalogSummary}

Return ONLY valid JSON matching this exact shape (all hex colors #RRGGBB):
{
  "themeMode": "light" | "dark",
  "aestheticDirection": "<concise 5-12 word art direction>",
  "layoutArchetype": "<distinct non-generic layout pattern tailored to product>",
  "palette": {
    "bg": "#RRGGBB",
    "surface": "#RRGGBB",
    "surfaceElevated": "#RRGGBB",
    "ink": "#RRGGBB",
    "muted": "#RRGGBB",
    "accent": "#RRGGBB",
    "accentForeground": "#RRGGBB",
    "border": "#RRGGBB"
  },
  "typography": {
    "displayFont": "<exact Google Font family name, e.g. Fraunces, Space Grotesk, Plus Jakarta Sans>",
    "bodyFont": "<exact Google Font family name, e.g. Inter, DM Sans, Public Sans>",
    "monoFont": "<optional Google Mono font, e.g. JetBrains Mono>"
  },
  "sectionStructure": ["<3 to 6 ordered sections/views cleanly structured for the product>"],
  "recommendedRegistryIds": ["<3 to 5 IDs from the registry list above>"],
  "placementRules": ["<2 to 4 concrete spacing, hierarchy, alignment, and 375px mobile placement rules>"]
}`;

    try {
        const result = await generateGeminiContentWithFallback({
            client,
            preferredModel,
            contents: [{ role: "user", parts: [{ text: architectPrompt }] }],
            config: {
                temperature: 0.7,
                maxOutputTokens: 1400,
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
            return null;
        }

        return validated.data;
    } catch (err) {
        console.warn("[design-architect] Lightweight planning skipped:", err);
        return null;
    }
}

/**
 * Compiles the bespoke DesignSpec and selected curated UI components into concise,
 * actionable system prompt guidance injected before primary code generation.
 */
export function formatDesignSpecForPrompt(spec: DesignSpec): string {
    const fontsHref = buildGoogleFontsStylesheetUrl(spec.typography);
    const snippets = retrieveRegistrySnippets(spec.recommendedRegistryIds, 5);
    const palette = spec.palette;
    const monoLine = spec.typography.monoFont
        ? `\n  --font-mono: "${spec.typography.monoFont}", monospace;`
        : "";

    const cssSnippet = `@import "tailwindcss";

:root {
  --background: ${palette.bg};
  --foreground: ${palette.ink};
  --card: ${palette.surface};
  --card-foreground: ${palette.ink};
  --muted: ${palette.surfaceElevated || palette.surface};
  --muted-foreground: ${palette.muted};
  --accent: ${palette.accent};
  --accent-foreground: ${palette.accentForeground || "#ffffff"};
  --border: ${palette.border};
  --font-display: "${spec.typography.displayFont}", sans-serif;
  --font-sans: "${spec.typography.bodyFont}", sans-serif;${monoLine}
}

@theme inline {
  --font-display: var(--font-display);
  --font-sans: var(--font-sans);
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

body {
  background-color: var(--background);
  color: var(--foreground);
  font-family: var(--font-sans);
}`;

    const sectionsList = spec.sectionStructure
        .map((s, idx) => `  ${idx + 1}. ${s}`)
        .join("\n");
    const placementList = spec.placementRules.map((r) => `  - ${r}`).join("\n");

    const componentSection =
        snippets.length > 0
            ? `\nCURATED DESIGN REGISTRY PRIMITIVES (adopt & emit these exact clean paths so UI renders consistently without reinventing low-level widgets):\n${snippets
                  .map(
                      (entry) =>
                          `--- ${entry.filePath} (exports: ${entry.exports.join(", ")}) ---\n${entry.code.trimEnd()}`
                  )
                  .join("\n\n")}`
            : "";

    return `=== BESPOKE DESIGN ARCHITECTURE FOR THIS BUILD ===
- Theme Polarity: ${spec.themeMode.toUpperCase()} MODE (${spec.aestheticDirection})
- Layout Archetype: ${spec.layoutArchetype}
- Google Fonts Link (/index.html <head>): ${fontsHref || "Select domain-matched Google Fonts link"}
- Canonical /src/index.css Tokens (always start with @import "tailwindcss";):
\`\`\`css
${cssSnippet}
\`\`\`
- Planned View & Section Sequence:
${sectionsList}
- Placement, Spacing & Responsive Discipline:
${placementList}${componentSection}`;
}
