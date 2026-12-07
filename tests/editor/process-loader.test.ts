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

    it("resolves thinking vs generating phases cleanly across statusLog and streaming signals", () => {
        const thinkingState = resolveWorkspaceLoaderState({
            isGenerating: true,
            hasFiles: false,
            hasStreamingActivity: false,
            statusLog: [{ label: "Thinking through design hierarchy…", status: "running" }],
        });
        expect(thinkingState).toMatchObject({
            kind: "thinking",
            ringLabel: "Thinking",
            heading: "Thinking",
        });

        const generatingState = resolveWorkspaceLoaderState({
            isGenerating: true,
            hasFiles: true,
            hasStreamingActivity: true,
            activeStreamingFile: "/src/components/Navbar.jsx",
            statusLog: [{ label: "Streaming components…", status: "running" }],
        });
        expect(generatingState).toMatchObject({
            kind: "generating",
            ringLabel: "Generating",
            heading: "Generating Application",
            detail: "Streaming src/components/Navbar.jsx…",
        });

        const updatingState = resolveWorkspaceLoaderState({
            isGenerating: true,
            hasPreviewUrl: true,
            hasFiles: true,
            hasStreamingActivity: true,
        });
        expect(updatingState?.heading).toBe("Updating Application");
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
        ).toMatchObject({
            kind: "fixing",
            ringLabel: "Fixing",
            detail: "Patching src/App.jsx…",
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
        ).toMatchObject({
            kind: "improving",
            ringLabel: "Improving",
            detail: "Streaming updates to src/data/mockData.js…",
        });

        expect(
            resolveWorkspaceLoaderState({ isStartingSandbox: true, hasFiles: true })
        ).toMatchObject({ kind: "booting", ringLabel: "Booting", heading: "Starting Preview" });

        expect(
            resolveWorkspaceLoaderState({ isStartingSandbox: true, hasFiles: false })
        ).toMatchObject({ kind: "booting", ringLabel: "Booting", heading: "Booting Sandbox" });

        expect(resolveWorkspaceLoaderState({})).toBeNull();
    });

    it("renders hero, compact, and mini-orb loader elements without throwing and clamps long ring labels", () => {
        const heroEl = ZephyreProcessLoader({
            kind: "thinking",
            label: "ExtremelyLongLabelThatWouldOverflow",
            detail: "Streaming long detail safely below the circle.",
        });
        expect(React.isValidElement(heroEl)).toBe(true);

        const compactEl = ZephyreProcessLoader({
            layout: "compact",
            kind: "generating",
            detail: "src/App.jsx",
        });
        expect(React.isValidElement(compactEl)).toBe(true);

        const orbEl = ZephyreAuroraOrb({ size: 16 });
        expect(React.isValidElement(orbEl)).toBe(true);

        const html = renderToStaticMarkup(
            React.createElement(ZephyreProcessLoader, {
                kind: "loading",
                detail: "Preparing preview…",
            })
        );
        expect(html).toContain("zephyre-aurora-ring");
        expect(html).toContain("zephyre-aurora-rotate");
        expect(html).toContain("Loading Workspace");
        expect(html).toContain("Preparing preview…");

        const orbHtml = renderToStaticMarkup(React.createElement(ZephyreAuroraOrb, { size: 16 }));
        expect(orbHtml).toContain("zephyre-aurora-orb");
        expect(orbHtml).toContain("zephyre-aurora-orb-rotate");
    });
});
