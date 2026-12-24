import { describe, expect, it } from "vitest";
import { appendPreviewLog, readPreviewLog, type PreviewLogEntry } from "@/lib/preview-log";

describe("preview log", () => {
    it("accepts only usable text and known levels", () => {
        expect(readPreviewLog({ level: "warn", text: " slow " })).toEqual({ level: "warn", text: "slow" });
        expect(readPreviewLog({ level: "<script>", text: "hi" })?.level).toBe("log");
        expect(readPreviewLog({ level: "log", text: "  " })).toBeNull();
        expect(readPreviewLog({ level: "log", text: { a: 1 } })).toBeNull();
        expect(readPreviewLog({ text: "x".repeat(5000) })?.text).toHaveLength(1000);
    });

    it("keeps the newest 200 entries with unique ids", () => {
        let entries: PreviewLogEntry[] = [];
        for (let i = 0; i < 230; i++) entries = appendPreviewLog(entries, { level: "log", text: String(i) }, i);
        expect(entries).toHaveLength(200);
        expect(entries[199].text).toBe("229");
        expect(new Set(entries.map((e) => e.id)).size).toBe(200);
    });
});
