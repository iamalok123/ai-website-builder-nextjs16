import type { AttachedFile } from "@/types/workspace";

export const MAX_FILE_SIZE_BYTES = 10 * 1024 * 1024; // 10MB
export const MAX_ATTACHMENTS_PER_REQUEST = 5;

export type AttachmentCategory = "image" | "pdf" | "text" | "data" | "code";

const ALLOWED_EXTENSIONS: Record<string, AttachmentCategory> = {
    // Images (Gemini Vision)
    png: "image",
    jpg: "image",
    jpeg: "image",
    webp: "image",
    svg: "image",
    gif: "image",

    // Documents
    pdf: "pdf",

    // Documentation & Text
    md: "text",
    markdown: "text",
    txt: "text",

    // Data Schemas & Records
    json: "data",
    csv: "data",

    // Code & Markup
    js: "code",
    jsx: "code",
    ts: "code",
    tsx: "code",
    html: "code",
    css: "code",
    py: "code",
    sql: "code",
};

const BLOCKED_EXTENSIONS = new Set([
    "exe",
    "bat",
    "cmd",
    "sh",
    "bin",
    "dll",
    "msi",
    "vbs",
    "ps1",
    "apk",
    "dmg",
    "zip",
    "tar",
    "gz",
    "7z",
    "rar",
    "iso",
]);

/**
 * Validates a user-supplied file against security guardrails and Gemini input constraints
 */
export function validateAttachment(file: File): {
    valid: boolean;
    error?: string;
    category?: AttachmentCategory;
} {
    if (!file) {
        return { valid: false, error: "No file provided" };
    }

    if (file.size === 0) {
        return { valid: false, error: `"${file.name}" is empty (0 bytes).` };
    }

    if (file.size > MAX_FILE_SIZE_BYTES) {
        return {
            valid: false,
            error: `"${file.name}" exceeds the 10MB limit (${formatFileSize(file.size)}). Please choose a smaller file.`,
        };
    }

    const ext = (file.name.split(".").pop() || "").toLowerCase();

    if (BLOCKED_EXTENSIONS.has(ext)) {
        return {
            valid: false,
            error: `Executable and archive files (.${ext}) are not allowed for security reasons.`,
        };
    }

    const category = ALLOWED_EXTENSIONS[ext] || (file.type.startsWith("image/") ? "image" : undefined);

    if (!category) {
        return {
            valid: false,
            error: `File type ".${ext || "unknown"}" is not supported. Please upload an image, PDF, Markdown, JSON, CSV, or code file.`,
        };
    }

    return { valid: true, category };
}

/**
 * Formats byte size into human readable string
 */
export function formatFileSize(bytes: number): string {
    if (bytes < 1024) return `${bytes} B`;
    if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
    return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
}

const COMPRESSIBLE_IMAGE_TYPES = new Set(["image/png", "image/jpeg", "image/webp"]);
const MAX_IMAGE_DIMENSION = 1600;
const MIN_BYTES_FOR_COMPRESSION = 200 * 1024;

/**
 * Downscales and WebP-compresses oversized raster images in-browser before uploading
 * to keep Supabase 1 GB free storage & Gemini Vision payload sizes lean.
 * Passes through SVGs, animated GIFs, small images, and server/test runs untouched.
 */
async function maybeCompressImageForUpload(
    file: File,
    category: AttachmentCategory
): Promise<File> {
    if (
        category !== "image" ||
        file.size < MIN_BYTES_FOR_COMPRESSION ||
        !COMPRESSIBLE_IMAGE_TYPES.has(file.type) ||
        typeof document === "undefined" ||
        typeof createImageBitmap !== "function"
    ) {
        return file;
    }

    let bitmap: ImageBitmap | null = null;
    try {
        bitmap = await createImageBitmap(file);
        const longestSide = Math.max(bitmap.width, bitmap.height);
        const scale = longestSide > MAX_IMAGE_DIMENSION ? MAX_IMAGE_DIMENSION / longestSide : 1;
        const targetW = Math.max(1, Math.round(bitmap.width * scale));
        const targetH = Math.max(1, Math.round(bitmap.height * scale));

        const canvas = document.createElement("canvas");
        canvas.width = targetW;
        canvas.height = targetH;
        const ctx = canvas.getContext("2d");
        if (!ctx) return file;

        ctx.drawImage(bitmap, 0, 0, targetW, targetH);

        const blob = await new Promise<Blob | null>((resolve) => {
            canvas.toBlob((out) => resolve(out), "image/webp", 0.82);
        });
        if (!blob || blob.size >= file.size) {
            return file;
        }

        const baseName = file.name.replace(/\.[^.]+$/, "");
        return new File([blob], `${baseName}.webp`, { type: "image/webp" });
    } catch {
        return file;
    } finally {
        bitmap?.close();
    }
}

/**
 * Reads a File object into an AttachedFile structure with base64/content and optional Supabase URL
 */
export async function processFileAttachment(
    file: File,
    options?: {
        // eslint-disable-next-line @typescript-eslint/no-explicit-any
        supabaseClient?: any;
        userId?: string;
        workspaceId?: string;
    }
): Promise<AttachedFile> {
    const validation = validateAttachment(file);
    if (!validation.valid || !validation.category) {
        throw new Error(validation.error || "Invalid file");
    }

    const { category } = validation;
    const optimizedFile = await maybeCompressImageForUpload(file, category);
    const name = optimizedFile.name;
    const type = optimizedFile.type || `application/octet-stream`;
    const size = optimizedFile.size;

    let content: string | undefined;
    let base64: string | undefined;
    let url: string | undefined;

    // 1. Upload images/PDFs to Supabase first when signed in to avoid base64 encoding altogether
    if (options?.supabaseClient && options.userId && (category === "image" || category === "pdf")) {
        try {
            const rawExt = name.split(".").pop() || (category === "pdf" ? "pdf" : "png");
            const ext = rawExt.toLowerCase().replace(/[^a-z0-9]/g, "") || (category === "pdf" ? "pdf" : "png");
            const path = `${options.userId}/${options.workspaceId ?? "home"}/${Date.now()}-${Math.random().toString(36).slice(2, 7)}.${ext}`;

            const { error: uploadError } = await options.supabaseClient.storage
                .from("workspace-images")
                .upload(path, optimizedFile, { contentType: type, upsert: false });

            if (!uploadError) {
                const { data } = options.supabaseClient.storage
                    .from("workspace-images")
                    .getPublicUrl(path);
                if (data?.publicUrl) {
                    url = data.publicUrl;
                }
            }
        } catch {
            // Silently fall back to inline base64 below
        }
    }

    // 2. Extract text content or fallback binary base64 when no persistent URL exists
    if (category === "text" || category === "data" || category === "code") {
        content = await optimizedFile.text();
    } else if (!url) {
        if (typeof FileReader !== "undefined") {
            base64 = await new Promise<string>((resolve, reject) => {
                const reader = new FileReader();
                reader.onload = () => {
                    const res = reader.result as string;
                    const commaIdx = res.indexOf(",");
                    resolve(commaIdx !== -1 ? res.slice(commaIdx + 1) : res);
                };
                reader.onerror = (err) => reject(err);
                reader.readAsDataURL(optimizedFile);
            });
        } else {
            const buf = await optimizedFile.arrayBuffer();
            base64 = Buffer.from(buf).toString("base64");
        }
    }

    return {
        name,
        type,
        size,
        ...(content !== undefined ? { content } : {}),
        ...(base64 !== undefined ? { base64 } : {}),
        ...(url !== undefined ? { url } : {}),
    };
}
