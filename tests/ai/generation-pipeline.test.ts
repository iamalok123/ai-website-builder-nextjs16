import { describe, it, expect, vi } from "vitest";

vi.mock("next/cache", () => ({
    revalidatePath: vi.fn(),
}));

vi.mock("@/lib/prisma", () => ({
    db: {},
}));

import { verifyAndSelfHealWorkspaceFiles } from "@/lib/generation-pipeline";
import type { GeminiModelsClient } from "@/lib/gemini-client";

describe("Generation Pipeline Verification & Anti-Stub Recovery", () => {
    it("detects missing /src/App.jsx before ensureStandardFiles masks it with a stub and synthesizes the full UI", async () => {
        const repairMock = vi.fn(async () => ({
            text: JSON.stringify({
                assistantMessage: "Generated /src/App.jsx",
                files: {
                    "/src/App.jsx": {
                        code: `import React, { useState } from 'react';
import { REPORTS } from './data/mockData';
export default function App() {
  const [query, setQuery] = useState('');
  return (
    <main className="min-h-screen bg-background text-foreground p-6">
      <input value={query} onChange={(e) => setQuery(e.target.value)} />
      <p>{REPORTS?.length || 0} reports</p>
    </main>
  );
}`,
                    },
                },
            }),
            candidates: [{ finishReason: "STOP" }],
        }));

        const mockClient: GeminiModelsClient = {
            generateContentStream: vi.fn(),
            generateContent: repairMock as unknown as GeminiModelsClient["generateContent"],
        };

        const result = await verifyAndSelfHealWorkspaceFiles({
            aiModels: mockClient,
            preferredModel: "gemini-3.5-flash",
            files: {
                "/src/index.css": { code: '@import "tailwindcss"; :root { --background: #FAF8F5; --foreground: #161513; }' },
                "/src/data/mockData.js": { code: "export const REPORTS = [{ id: '1', title: 'Synthesis' }];" },
            },
            dependencies: {},
            title: "Aether Research Agent",
            userPrompt: "Build a research agent like gemini",
            requireCompleteApp: true,
            contextLabel: "test-missing-root",
        });

        expect(repairMock).toHaveBeenCalledTimes(1);
        expect(result.hasCriticalRootStub).toBe(false);
        expect(result.syntaxErrors).toEqual([]);
        expect(result.files["/src/App.jsx"].code).toContain("useState");
    });

    it("flags hasCriticalRootStub when recovery fails so callers never commit a blank black screen", async () => {
        const mockClient: GeminiModelsClient = {
            generateContentStream: vi.fn(),
            generateContent: vi.fn(async () => ({ text: "" })) as unknown as GeminiModelsClient["generateContent"],
        };

        const result = await verifyAndSelfHealWorkspaceFiles({
            aiModels: mockClient,
            preferredModel: "gemini-3.5-flash",
            files: {
                "/src/index.css": { code: '@import "tailwindcss";' },
            },
            dependencies: {},
            title: "Broken App",
            userPrompt: "Build a research agent",
            requireCompleteApp: true,
            contextLabel: "test-unrecovered-stub",
        });

        expect(result.hasCriticalRootStub).toBe(true);
        expect(result.syntaxErrors.some((e) => e.path === "/src/App.jsx")).toBe(true);
    });
});
