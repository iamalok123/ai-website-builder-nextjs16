import { matchPhotoTopics, photoUrls, type PhotoTopic } from "@/lib/photo-library";
import { isSafeExternalUrl } from "@/lib/security";

/** Plain texture-like pictures for apps whose subject has no photo topic. */
const NEUTRAL_TOPICS: PhotoTopic[] = ["art", "nature"];

function selectDomainPool(hintText: string): string[] {
    const topics = matchPhotoTopics(hintText || "", 2);
    return (topics.length > 0 ? topics : NEUTRAL_TOPICS).flatMap(photoUrls);
}

const UNSPLASH_PHOTO_URL_REGEX = /https:\/\/images\.unsplash\.com\/photo-[a-zA-Z0-9_-]+(?:\?[^\s"'`)]*)?/g;

/** A catalogue can hold a few dozen pictures; the checks run in parallel. */
const MAX_CHECKED_PHOTOS = 40;

const mediaHealthCache = new Map<string, { ok: boolean; expiresAt: number }>();
const MEDIA_CACHE_TTL_MS = 15 * 60 * 1000;

async function isImageUrlHealthy(url: string): Promise<boolean> {
    if (!isSafeExternalUrl(url, false)) return false;

    const cached = mediaHealthCache.get(url);
    if (cached && cached.expiresAt > Date.now()) {
        return cached.ok;
    }

    try {
        const res = await fetch(url, {
            method: "HEAD",
            signal: AbortSignal.timeout(1200),
            redirect: "manual",
        });
        // Treat explicit 404/410 as broken; fail open on 429/network hiccups so offline environments remain unaffected
        const broken = res.status === 404 || res.status === 410;
        const ok = !broken;
        mediaHealthCache.set(url, { ok, expiresAt: Date.now() + MEDIA_CACHE_TTL_MS });
        return ok;
    } catch {
        return true;
    }
}

/**
 * Checks unique Unsplash photo URLs generated across project files in parallel (<1.2s cap)
 * and replaces any dead 404/410 URLs with verified domain-matched imagery.
 */
export async function healBrokenUnsplashUrls(
    files: Record<string, { code: string }>,
    domainHint: string
): Promise<Record<string, { code: string }>> {
    const discovered = new Set<string>();
    for (const [path, fileObj] of Object.entries(files)) {
        if (!fileObj?.code) continue;
        if (!/\.(jsx|tsx|js|ts|html|json)$/i.test(path)) continue;
        const matches = fileObj.code.match(UNSPLASH_PHOTO_URL_REGEX) || [];
        for (const m of matches) {
            discovered.add(m);
            if (discovered.size >= MAX_CHECKED_PHOTOS) break;
        }
        if (discovered.size >= MAX_CHECKED_PHOTOS) break;
    }

    if (discovered.size === 0) return files;

    const urlsToCheck = Array.from(discovered);
    const checks = await Promise.allSettled(urlsToCheck.map((url) => isImageUrlHealthy(url)));

    const replacements = new Map<string, string>();
    // Prefer pictures the app does not already show.
    const pool = selectDomainPool(domainHint);
    const stem = (url: string) => url.split("?")[0];
    const inUse = new Set(urlsToCheck.map(stem));
    const unused = pool.filter((url) => !inUse.has(stem(url)));
    if (unused.length > 0) pool.splice(0, pool.length, ...unused);
    let poolIdx = 0;

    urlsToCheck.forEach((url, idx) => {
        const res = checks[idx];
        if (res.status === "fulfilled" && res.value === false) {
            replacements.set(url, pool[poolIdx % pool.length]);
            poolIdx++;
        }
    });

    if (replacements.size === 0) {
        return files;
    }

    const updated: Record<string, { code: string }> = { ...files };
    for (const [path, fileObj] of Object.entries(updated)) {
        if (!fileObj?.code) continue;
        let nextCode = fileObj.code;
        let changed = false;
        for (const [brokenUrl, safeUrl] of replacements.entries()) {
            if (nextCode.includes(brokenUrl)) {
                nextCode = nextCode.split(brokenUrl).join(safeUrl);
                changed = true;
            }
        }
        if (changed) {
            updated[path] = { code: nextCode };
        }
    }

    return updated;
}

export function clearMediaHealthCache(): void {
    mediaHealthCache.clear();
}

export const MAX_EXTERNAL_ASSET_BYTES = 10 * 1024 * 1024;
export const MAX_ACTIVE_TURN_BINARY_BYTES = 12 * 1024 * 1024;

/**
 * Fetches an external binary image or PDF attachment safely with SSRF checks,
 * redirect blocking, timeouts, and strict byte limits to keep Render Free RAM bounded.
 */
export async function fetchSafeExternalBinary(
    rawUrl: string,
    fallbackMime: string
): Promise<{ base64: string; mimeType: string; byteLength: number } | null> {
    if (!isSafeExternalUrl(rawUrl)) {
        console.warn("[Security SSRF Block] Blocked untrusted URL:", rawUrl);
        return null;
    }

    const res = await fetch(rawUrl, {
        signal: AbortSignal.timeout(5000),
        redirect: "manual",
    });

    if (!res.ok) return null;

    const declaredLength = Number(res.headers.get("content-length") || "0");
    if (declaredLength > MAX_EXTERNAL_ASSET_BYTES) {
        console.warn("[Security] Skipped oversized external attachment:", rawUrl);
        return null;
    }

    const buf = await res.arrayBuffer();
    if (buf.byteLength > MAX_EXTERNAL_ASSET_BYTES) {
        console.warn("[Security] Skipped oversized external attachment body:", rawUrl);
        return null;
    }

    return {
        base64: Buffer.from(buf).toString("base64"),
        mimeType: res.headers.get("content-type") || fallbackMime,
        byteLength: buf.byteLength,
    };
}
