import { describe, expect, it } from "vitest";
import { ZEPHYRE_ERROR_BRIDGE_SCRIPT, upgradeErrorBridge } from "@/lib/e2b-scripts";
import { previewScale } from "@/lib/preview-scale";

describe("previewScale", () => {
    it("corrects a preview that was given a fraction of its frame, and stays stable", () => {
        const first = previewScale({ width: 393, height: 771 }, { width: 164, height: 322 });
        expect(first).toBeCloseTo(2.4, 1);
        expect(previewScale({ width: 943, height: 1850 }, { width: 393, height: 771 })).toBeCloseTo(first, 1);
    });
    it("leaves a normal, resizing or silent preview alone", () => {
        expect(previewScale({ width: 393, height: 771 }, { width: 393, height: 771 })).toBe(1);
        expect(previewScale({ width: 700, height: 771 }, { width: 500, height: 771 })).toBe(1);
        expect(previewScale({ width: 393, height: 771 }, { width: undefined, height: "x" })).toBe(1);
    });
});

describe("upgradeErrorBridge", () => {
    it("replaces the saved bridge and keeps the rest of the page", () => {
        const page = upgradeErrorBridge('<head><title>A</title><script id="zephyre-error-bridge">old()</script></head><body>B</body>');
        expect(page).toBe(`<head><title>A</title>${ZEPHYRE_ERROR_BRIDGE_SCRIPT.trim()}</head><body>B</body>`);
        expect(upgradeErrorBridge(page)).toBe(page);
        expect(upgradeErrorBridge("<body>plain</body>")).toBe("<body>plain</body>");
    });
});
