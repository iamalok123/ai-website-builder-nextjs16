import { isSafeExternalUrl } from "@/lib/security";

// Curated verified high-resolution photography organized by app domain so broken
// hallucinated stock URLs are swapped cleanly without external API quota latency.
const DOMAIN_MEDIA_POOLS: Record<string, string[]> = {
    tech: [
        "https://images.unsplash.com/photo-1518770660439-4636190af475?w=1200&auto=format&fit=crop&q=80",
        "https://images.unsplash.com/photo-1555066931-4365d14bab8c?w=1200&auto=format&fit=crop&q=80",
        "https://images.unsplash.com/photo-1550751827-4bd374c3f58b?w=1200&auto=format&fit=crop&q=80",
        "https://images.unsplash.com/photo-1451187580459-43490279c0fa?w=1200&auto=format&fit=crop&q=80",
    ],
    commerce: [
        "https://images.unsplash.com/photo-1441986300917-64674bd600d8?w=1200&auto=format&fit=crop&q=80",
        "https://images.unsplash.com/photo-1523275335684-37898b6baf30?w=1200&auto=format&fit=crop&q=80",
        "https://images.unsplash.com/photo-1505740420928-5e560c06d30e?w=1200&auto=format&fit=crop&q=80",
        "https://images.unsplash.com/photo-1542291026-7eec264c27ff?w=1200&auto=format&fit=crop&q=80",
    ],
    finance: [
        "https://images.unsplash.com/photo-1611974789855-9c2a0a7236a3?w=1200&auto=format&fit=crop&q=80",
        "https://images.unsplash.com/photo-1579621970563-ebec7560ff3e?w=1200&auto=format&fit=crop&q=80",
        "https://images.unsplash.com/photo-1639762681485-074b7f938ba0?w=1200&auto=format&fit=crop&q=80",
        "https://images.unsplash.com/photo-1551288049-bebda4e38f71?w=1200&auto=format&fit=crop&q=80",
    ],
    food: [
        "https://images.unsplash.com/photo-1504674900247-0877df9cc836?w=1200&auto=format&fit=crop&q=80",
        "https://images.unsplash.com/photo-1546069901-ba9599a7e63c?w=1200&auto=format&fit=crop&q=80",
        "https://images.unsplash.com/photo-1565299624946-b28f40a0ae38?w=1200&auto=format&fit=crop&q=80",
        "https://images.unsplash.com/photo-1555396273-367ea4eb4db5?w=1200&auto=format&fit=crop&q=80",
    ],
    media: [
        "https://images.unsplash.com/photo-1536440136628-849c177e76a1?w=1200&auto=format&fit=crop&q=80",
        "https://images.unsplash.com/photo-1511671782779-c97d3d27a1d4?w=1200&auto=format&fit=crop&q=80",
        "https://images.unsplash.com/photo-1478737270239-2f02b77fc618?w=1200&auto=format&fit=crop&q=80",
        "https://images.unsplash.com/photo-1518676590629-3dcbd9c5a5c9?w=1200&auto=format&fit=crop&q=80",
    ],
    general: [
        "https://images.unsplash.com/photo-1579546929518-9e396f3cc809?w=1200&auto=format&fit=crop&q=80",
        "https://images.unsplash.com/photo-1557683316-973673baf926?w=1200&auto=format&fit=crop&q=80",
        "https://images.unsplash.com/photo-1618005182384-a83a8bd57fbe?w=1200&auto=format&fit=crop&q=80",
        "https://images.unsplash.com/photo-1634017839464-5c339ebe3cb4?w=1200&auto=format&fit=crop&q=80",
    ],
};

function selectDomainPool(hintText: string): string[] {
    const lower = (hintText || "").toLowerCase();
    if (/(shop|store|fashion|shoe|watch|cart|product|commerce|retail)/.test(lower)) {
        return DOMAIN_MEDIA_POOLS.commerce;
    }
    if (/(food|restaurant|menu|recipe|coffee|bakery|kitchen|dining)/.test(lower)) {
        return DOMAIN_MEDIA_POOLS.food;
    }
    if (/(bank|fintech|crypto|stock|wallet|trading|finance|portfolio|invest)/.test(lower)) {
        return DOMAIN_MEDIA_POOLS.finance;
    }
    if (/(movie|cinema|stream|music|podcast|video|album|film|concert)/.test(lower)) {
        return DOMAIN_MEDIA_POOLS.media;
    }
    if (/(code|ai|saas|dashboard|dev|cloud|cyber|analytics|software)/.test(lower)) {
        return DOMAIN_MEDIA_POOLS.tech;
    }
    return DOMAIN_MEDIA_POOLS.general;
}

const UNSPLASH_PHOTO_URL_REGEX = /https:\/\/images\.unsplash\.com\/photo-[a-zA-Z0-9_-]+(?:\?[^\s"'`)]*)?/g;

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
            if (discovered.size >= 12) break;
        }
        if (discovered.size >= 12) break;
    }

    if (discovered.size === 0) return files;

    const urlsToCheck = Array.from(discovered);
    const checks = await Promise.allSettled(urlsToCheck.map((url) => isImageUrlHealthy(url)));

    const replacements = new Map<string, string>();
    const pool = selectDomainPool(domainHint);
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
