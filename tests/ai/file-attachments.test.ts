import { describe, it, expect } from "vitest";
import {
    validateAttachment,
    processFileAttachment,
    formatFileSize,
    MAX_FILE_SIZE_BYTES,
} from "@/lib/file-attachments";
import {
    sanitizeAttachedFiles,
    sanitizeMessagesForPersistence,
    extractWorkspaceMessageMeta,
} from "@/lib/message-sanitizer";

describe("File Attachments & Gemini Guardrails", () => {
    it("should accept valid image files (png, jpg, webp, svg)", () => {
        const pngFile = new File(["dummy content"], "mockup.png", { type: "image/png" });
        const res = validateAttachment(pngFile);
        expect(res.valid).toBe(true);
        expect(res.category).toBe("image");
    });

    it("should accept PDF specification documents", () => {
        const pdfFile = new File(["%PDF-1.4 dummy"], "spec.pdf", { type: "application/pdf" });
        const res = validateAttachment(pdfFile);
        expect(res.valid).toBe(true);
        expect(res.category).toBe("pdf");
    });

    it("should accept JSON mock data and schema files", () => {
        const jsonFile = new File(['{"products": []}'], "data.json", { type: "application/json" });
        const res = validateAttachment(jsonFile);
        expect(res.valid).toBe(true);
        expect(res.category).toBe("data");
    });

    it("should accept CSV tabular records", () => {
        const csvFile = new File(["id,name,price\n1,Widget,10"], "items.csv", { type: "text/csv" });
        const res = validateAttachment(csvFile);
        expect(res.valid).toBe(true);
        expect(res.category).toBe("data");
    });

    it("should accept source code files (jsx, tsx, js, css, html)", () => {
        const jsxFile = new File(["export function Card() {}"], "Card.jsx", { type: "text/javascript" });
        const res = validateAttachment(jsxFile);
        expect(res.valid).toBe(true);
        expect(res.category).toBe("code");
    });

    it("should reject empty files (0 bytes)", () => {
        const emptyFile = new File([], "empty.txt", { type: "text/plain" });
        const res = validateAttachment(emptyFile);
        expect(res.valid).toBe(false);
        expect(res.error).toContain("empty");
    });

    it("should reject files exceeding 10MB limit", () => {
        // Create 11MB dummy slice
        const bigFile = {
            name: "giant-mockup.png",
            size: MAX_FILE_SIZE_BYTES + 1024,
            type: "image/png",
        } as unknown as File;

        const res = validateAttachment(bigFile);
        expect(res.valid).toBe(false);
        expect(res.error).toContain("exceeds the 10MB limit");
    });

    it("should reject malicious executables and dangerous archives as security guardrail", () => {
        const dangerousExtensions = ["virus.exe", "script.bat", "run.sh", "library.dll", "archive.zip", "setup.msi"];

        for (const filename of dangerousExtensions) {
            const badFile = new File(["payload"], filename, { type: "application/octet-stream" });
            const res = validateAttachment(badFile);
            expect(res.valid).toBe(false);
            expect(res.error).toContain("not allowed for security reasons");
        }
    });

    it("should correctly format byte sizes", () => {
        expect(formatFileSize(500)).toBe("500 B");
        expect(formatFileSize(2048)).toBe("2.0 KB");
        expect(formatFileSize(1572864)).toBe("1.5 MB");
    });

    it("should strip base64 once Supabase Storage URL exists in processFileAttachment", async () => {
        const imgFile = new File(["png-binary"], "mockup.png", { type: "image/png" });
        let uploadOpts: unknown;
        const mockSupabase = {
            storage: {
                from: () => ({
                    upload: async (_path: string, _file: unknown, opts: unknown) => {
                        uploadOpts = opts;
                        return { error: null };
                    },
                    getPublicUrl: () => ({ data: { publicUrl: "https://proj.supabase.co/storage/v1/object/public/workspace-images/u/mockup.png" } }),
                }),
            },
        };

        const processed = await processFileAttachment(imgFile, {
            supabaseClient: mockSupabase,
            userId: "user_1",
            workspaceId: "ws_1",
        });

        expect(uploadOpts).toEqual(expect.objectContaining({ upsert: false }));
        expect(processed.url).toContain("https://proj.supabase.co/");
        expect(processed.base64).toBeUndefined();

        const offlineFallback = await processFileAttachment(imgFile);
        expect(offlineFallback.url).toBeUndefined();
        expect(offlineFallback.base64).toBe(Buffer.from("png-binary").toString("base64"));
    });

    it("should strip binary base64 blobs cleanly on DB persistence and compute workspace metadata", () => {
        const sanitizedFiles = sanitizeAttachedFiles([
            {
                name: "mockup.png",
                type: "image/png",
                size: 2_500_000,
                url: "https://cdn.example.com/mockup.png",
                base64: "HUGE_BASE64_STRING",
            },
            {
                name: "notes.md",
                type: "text/markdown",
                size: 120,
                content: "# Spec",
            },
        ]);
        expect(sanitizedFiles?.[0].base64).toBeUndefined();
        expect(sanitizedFiles?.[0].url).toBe("https://cdn.example.com/mockup.png");
        expect(sanitizedFiles?.[1].content).toBe("# Spec");

        const persistedMsgs = sanitizeMessagesForPersistence([
            {
                role: "user",
                content: "Build a CRM dashboard",
                attachedFiles: [
                    {
                        name: "offline-screenshot.png",
                        type: "image/png",
                        size: 3_000_000,
                        base64: "RAW_BASE64_WITHOUT_URL",
                    },
                ],
            },
            { role: "assistant", content: "Built your CRM!" },
        ]);

        expect(persistedMsgs[0].attachedFiles?.[0].base64).toBeUndefined();
        expect(persistedMsgs[0].attachedFiles?.[0].name).toBe("offline-screenshot.png");

        const meta = extractWorkspaceMessageMeta(persistedMsgs);
        expect(meta.firstPrompt).toBe("Build a CRM dashboard");
        expect(meta.messageCount).toBe(2);
    });
});
