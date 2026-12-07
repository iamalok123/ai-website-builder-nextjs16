import { describe, it, expect } from "vitest";
import React from "react";
import {
    PROCESS_LOADER_PRESETS,
    resolveWorkspaceLoaderState,
} from "@/lib/process-loader";
import {
    ZephyreAuroraOrb,
    ZephyreProcessLoader,
} from "@/components/OrbitalRingLoader";
import { renderToStaticMarkup } from "react-dom/server";

describe("Workspace Process Loader State Resolver & Components", () => {
    it("keeps every preset inner-ring word bounded so circular text never overflows", () => {
        for (const preset of Object.values(PROCESS_LOADER_PRESETS)) {
            expect(preset.ringLabel.length).toBeGreaterThan(0);
            expect(preset.ringLabel.length).toBeLessThanOrEqual(11);
            expect(preset.ringLabel).not.toContain(" ");
        }
    });

    it("resolves ordered thinking -> generating -> validation phases without repeating the orb word below", () => {
        const initialThinking = resolveWorkspaceLoaderState({
            isGenerating: true,
            hasFiles: false,
            hasStreamingActivity: false,
            statusLog: [{ label: "Thinking…", status: "running" }],
        });
        expect(initialThinking).toEqual({
            kind: "thinking",
            ringLabel: "Thinking",
            step: "Planning layout architecture and component structure…",
        });

        const followUpThinking = resolveWorkspaceLoaderState({
            isGenerating: true,
            hasFiles: true,
            hasStreamingActivity: false,
            statusLog: [{ label: "Structuring The Modules", status: "running" }],
        });
        expect(followUpThinking).toEqual({
            kind: "thinking",
            ringLabel: "Thinking",
            step: "Structuring The Modules",
        });

        const generatingState = resolveWorkspaceLoaderState({
            isGenerating: true,
            hasFiles: true,
            hasStreamingActivity: true,
            activeStreamingFile: "/src/components/Navbar.jsx",
            statusLog: [{ label: "Streaming components…", status: "running" }],
        });
        expect(generatingState).toEqual({
            kind: "generating",
            ringLabel: "Generating",
            step: "Streaming src/components/Navbar.jsx…",
        });

        const validatingState = resolveWorkspaceLoaderState({
            isGenerating: true,
            hasPreviewUrl: true,
            hasFiles: true,
            hasStreamingActivity: false,
            statusLog: [{ label: "Validating packages…", status: "running" }],
        });
        expect(validatingState).toEqual({
            kind: "generating",
            ringLabel: "Generating",
            step: "Validating packages…",
        });
    });

    it("prioritizes restore, fix, audit, improve, and sandbox boot phases accurately", () => {
        expect(
            resolveWorkspaceLoaderState({ isRevertingSnapshot: true, isGenerating: true })
        ).toMatchObject({ kind: "restoring", ringLabel: "Restoring" });

        expect(
            resolveWorkspaceLoaderState({
                isFixingError: true,
                activeStreamingFile: "/src/App.jsx",
            })
        ).toEqual({
            kind: "fixing",
            ringLabel: "Fixing",
            step: "Patching src/App.jsx…",
        });

        expect(resolveWorkspaceLoaderState({ isPolishingUi: true })).toMatchObject({
            kind: "auditing",
            ringLabel: "Auditing",
        });

        expect(
            resolveWorkspaceLoaderState({
                isImproving: true,
                activeStreamingFile: "/src/data/mockData.js",
            })
        ).toEqual({
            kind: "improving",
            ringLabel: "Improving",
            step: "Streaming updates to src/data/mockData.js…",
        });

        expect(
            resolveWorkspaceLoaderState({ isStartingSandbox: true, hasFiles: true })
        ).toEqual({
            kind: "booting",
            ringLabel: "Booting",
            step: "Connecting workspace files and starting dev server…",
        });

        expect(
            resolveWorkspaceLoaderState({ isStartingSandbox: true, hasFiles: false })
        ).toEqual({
            kind: "booting",
            ringLabel: "Booting",
            step: "Starting live cloud container and development server…",
        });

        expect(resolveWorkspaceLoaderState({})).toBeNull();
    });

    it("renders hero, compact, and mini-orb loader elements without duplicate below-orb headings", () => {
        const heroEl = ZephyreProcessLoader({
            kind: "thinking",
            label: "ExtremelyLongLabelThatWouldOverflow",
            step: "Structuring The Modules",
        });
        expect(React.isValidElement(heroEl)).toBe(true);

        const compactEl = ZephyreProcessLoader({
            layout: "compact",
            kind: "generating",
            step: "Streaming src/App.jsx…",
        });
        expect(React.isValidElement(compactEl)).toBe(true);

        const orbEl = ZephyreAuroraOrb({ size: 16 });
        expect(React.isValidElement(orbEl)).toBe(true);

        const html = renderToStaticMarkup(
            React.createElement(ZephyreProcessLoader, {
                kind: "thinking",
                step: "Structuring The Modules",
            })
        );
        expect(html).toContain("zephyre-aurora-ring");
        expect(html).toContain("zephyre-aurora-rotate");
        expect(html).toContain("Structuring The Modules");
        expect(html).not.toContain("<p class=\"w-full truncate");

        const orbHtml = renderToStaticMarkup(React.createElement(ZephyreAuroraOrb, { size: 16 }));
        expect(orbHtml).toContain("zephyre-aurora-orb");
        expect(orbHtml).toContain("zephyre-aurora-orb-rotate");
    });
});
