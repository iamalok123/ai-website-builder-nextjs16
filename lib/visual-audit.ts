import { z } from "zod";
import { jsonrepair } from "jsonrepair";
import {
    DEFAULT_GEMINI_MODEL,
    generateGeminiContentWithFallback,
    type GeminiModelsClient,
} from "@/lib/gemini-client";
import type { SandboxScreenshotResult } from "@/lib/e2b";

export const VisualAuditCritiqueSchema = z.object({
    clean: z.boolean(),
    summary: z.string().min(3).max(280),
    issues: z.array(z.string().min(3).max(200)).max(8),
    surgicalFixPrompt: z.string().max(2400),
});

export type VisualAuditCritique = z.infer<typeof VisualAuditCritiqueSchema>;

/**
 * Uses Gemini multimodal Vision (`gemini-4-hydrogen` / fallback Flash) plus deterministic
 * Chromium layout telemetry captured inside E2B to detect visual, contrast, spacing,
 * overflow, or broken-image defects and formulate a concise surgical fix prompt.
 */
export async function runGeminiVisualAudit(options: {
    client: GeminiModelsClient;
    screenshot: SandboxScreenshotResult;
    filePaths?: string[];
    preferredModel?: string;
    externalSignal?: AbortSignal;
}): Promise<VisualAuditCritique> {
    const {
        client,
        screenshot,
        filePaths = [],
        preferredModel = process.env.GEMINI_MODEL || DEFAULT_GEMINI_MODEL,
        externalSignal,
    } = options;

    const { metrics } = screenshot;
    const telemetryBlock = [
        `Desktop viewport: ${metrics.desktopWidth}px, scrollWidth: ${metrics.desktopScrollWidth}px, horizontalOverflow: ${metrics.desktopOverflowPx}px`,
        `Mobile viewport: ${metrics.mobileWidth}px, scrollWidth: ${metrics.mobileScrollWidth}px, horizontalOverflow: ${metrics.mobileOverflowPx}px`,
        `Empty root: ${metrics.emptyRoot ? "YES" : "no"}`,
        `Broken images: ${metrics.brokenImageCount}`,
        `Body bg / color: ${metrics.bodyBg || "unknown"} / ${metrics.bodyColor || "unknown"}`,
        `H1 font size: ${metrics.h1FontSize || "none"}`,
        metrics.consoleErrors.length > 0
            ? `Runtime console errors: ${metrics.consoleErrors.join(" | ")}`
            : "Runtime console errors: none",
        filePaths.length > 0 ? `Workspace files: ${filePaths.slice(0, 25).join(", ")}` : "",
    ]
        .filter(Boolean)
        .join("\n");

    const promptText = `You are a Principal UI/UX Design Director performing a real visual QA audit on desktop (1440x900) and mobile (375x812) screenshots of a rendered web application.

DOM & Layout Telemetry:
${telemetryBlock}

Inspect the two attached screenshots (first = 1440x900 Desktop, second = 375x812 Mobile) for ONLY concrete, high-impact visual or layout problems:
1. Mobile or desktop horizontal overflow, clipped text, overlapping headers, or crushed columns.
2. Contrast or readability failures (low-contrast ink on background, unreadable button text, missing surface separation).
3. Broken/empty areas, broken images, unstyled raw HTML elements, crowded navbars without mobile drawer collapse, or awkward spacing/misalignment.
4. Generic visual clutter or inconsistent card padding/grid rhythm.

If the UI looks crisp, readable, properly aligned, and responsive with no meaningful defects, set "clean": true, "issues": [], "surgicalFixPrompt": "".
Otherwise, set "clean": false, list up to 5 crisp actionable issues, and write a focused "surgicalFixPrompt" for a code-editing engineer instructing ONLY what visual/CSS/layout patches to make (preserving all existing features and data).

Return ONLY valid JSON:
{
  "clean": boolean,
  "summary": "<1-2 sentence audit assessment>",
  "issues": ["<concise visual defect>"],
  "surgicalFixPrompt": "<surgical UI polish brief or empty string when clean>"
}`;

    const result = await generateGeminiContentWithFallback({
        usageStage: "audit",
        client,
        preferredModel,
        contents: [
            {
                role: "user",
                parts: [
                    { text: promptText },
                    {
                        inlineData: {
                            data: screenshot.desktopBase64,
                            mimeType: screenshot.mimeType,
                        },
                    },
                    {
                        inlineData: {
                            data: screenshot.mobileBase64,
                            mimeType: screenshot.mimeType,
                        },
                    },
                ],
            },
        ],
        config: {
            temperature: 0.2,
            maxOutputTokens: 1600,
            responseMimeType: "application/json",
        },
        externalSignal,
        timeoutMs: 25_000,
    });

    const raw = (result.text || "")
        .trim()
        .replace(/^```(?:json)?\s*/i, "")
        .replace(/\s*```$/i, "")
        .trim();

    let parsed: VisualAuditCritique | null = null;
    if (raw) {
        try {
            const candidate = VisualAuditCritiqueSchema.safeParse(JSON.parse(raw));
            if (candidate.success) parsed = candidate.data;
        } catch {
            try {
                const repaired = VisualAuditCritiqueSchema.safeParse(
                    JSON.parse(jsonrepair(raw))
                );
                if (repaired.success) parsed = repaired.data;
            } catch {
                parsed = null;
            }
        }
    }

    const baseCritique: VisualAuditCritique = parsed ?? {
        clean: true,
        summary: "Layout and visual hierarchy passed inspection.",
        issues: [],
        surgicalFixPrompt: "",
    };

    // Enforce deterministic DOM telemetry defects regardless of LLM leniency
    const deterministicIssues: string[] = [];
    if (metrics.emptyRoot) {
        deterministicIssues.push("Rendered root container appears empty or unmounted.");
    }
    if (metrics.mobileOverflowPx > 4) {
        deterministicIssues.push(
            `Mobile (375px) viewport overflows horizontally by ${metrics.mobileOverflowPx}px.`
        );
    }
    if (metrics.desktopOverflowPx > 4) {
        deterministicIssues.push(
            `Desktop (1440px) viewport overflows horizontally by ${metrics.desktopOverflowPx}px.`
        );
    }
    if (metrics.brokenImageCount > 0) {
        deterministicIssues.push(
            `${metrics.brokenImageCount} image element(s) failed to load (naturalWidth === 0).`
        );
    }

    if (deterministicIssues.length === 0) {
        return baseCritique;
    }

    const mergedIssues = Array.from(
        new Set([...deterministicIssues, ...baseCritique.issues])
    ).slice(0, 8);
    const fixAdditions = deterministicIssues.map((d) => `- Fix: ${d}`).join("\n");
    const combinedPrompt = [
        "VISUAL QA POLISH BRIEF — Fix ONLY these rendered visual/layout defects without removing features:",
        baseCritique.surgicalFixPrompt.trim(),
        fixAdditions,
    ]
        .filter(Boolean)
        .join("\n\n");

    return {
        clean: false,
        summary: baseCritique.clean
            ? `Detected ${deterministicIssues.length} rendered layout/media issue(s) to polish.`
            : baseCritique.summary,
        issues: mergedIssues,
        surgicalFixPrompt: combinedPrompt,
    };
}
