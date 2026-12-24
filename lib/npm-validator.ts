export const BUILTIN_SAFE_PACKAGES: ReadonlySet<string> = new Set([
    "react",
    "react-dom",
    "lucide-react",
    "clsx",
    "tailwind-merge",
    "class-variance-authority",
    "motion",
    "@radix-ui/react-dialog",
    "@radix-ui/react-tabs",
    "@radix-ui/react-dropdown-menu",
    "@radix-ui/react-slot",
    "@vitejs/plugin-react",
    "vite",
    "tailwindcss",
    "@tailwindcss/vite",
    "sass",
    "express",
    "cors",
]);

const VALID_NPM_PACKAGE_NAME_REGEX =
    /^(?:@[a-z0-9-~][a-z0-9-._~]*\/)?[a-z0-9-~][a-z0-9-._~]*$/i;

const NPM_CACHE_TTL_MS = 10 * 60 * 1000;
const NPM_FETCH_TIMEOUT_MS = 3000;

interface CacheEntry {
    valid: boolean;
    expiresAt: number;
}

const validatedPackageCache = new Map<string, CacheEntry>();

function encodePackagePath(pkg: string): string {
    return pkg
        .trim()
        .split("/")
        .map((segment) => encodeURIComponent(segment))
        .join("/");
}

async function checkNpmPackageExists(pkg: string): Promise<"valid" | "missing" | "unknown"> {
    const encodedPath = encodePackagePath(pkg);
    const url = `https://registry.npmjs.org/${encodedPath}/latest`;

    let res = await fetch(url, {
        method: "HEAD",
        signal: AbortSignal.timeout(NPM_FETCH_TIMEOUT_MS),
    });

    if (res.status === 405) {
        res = await fetch(url, {
            method: "GET",
            signal: AbortSignal.timeout(NPM_FETCH_TIMEOUT_MS),
        });
    }

    if (res.ok) return "valid";
    if (res.status === 404) return "missing";
    return "unknown";
}

/**
 * Validates npm dependency names against https://registry.npmjs.org using
 * lightweight HEAD lookups (falling back to GET on 405) and a 10-minute cache
 * so hallucinated packages cannot break container builds.
 */
export async function validateDependencies(
    deps: Record<string, string>
): Promise<Record<string, string>> {
    const valid: Record<string, string> = {};
    const now = Date.now();

    await Promise.all(
        Object.entries(deps).map(async ([rawPkg, version]) => {
            const pkg = rawPkg.trim();
            if (!pkg || !VALID_NPM_PACKAGE_NAME_REGEX.test(pkg) || typeof version !== "string") {
                return;
            }

            if (BUILTIN_SAFE_PACKAGES.has(pkg)) {
                valid[pkg] = version;
                return;
            }

            const cached = validatedPackageCache.get(pkg);
            if (cached && cached.expiresAt > now) {
                if (cached.valid) {
                    valid[pkg] = version;
                }
                return;
            }
            if (cached) {
                validatedPackageCache.delete(pkg);
            }

            try {
                const status = await checkNpmPackageExists(pkg);
                if (status === "valid") {
                    validatedPackageCache.set(pkg, {
                        valid: true,
                        expiresAt: Date.now() + NPM_CACHE_TTL_MS,
                    });
                    valid[pkg] = version;
                } else if (status === "missing") {
                    validatedPackageCache.set(pkg, {
                        valid: false,
                        expiresAt: Date.now() + NPM_CACHE_TTL_MS,
                    });
                }
            } catch {
                // Network failure or timeout: skip unverified package without poisoning cache
            }
        })
    );

    return valid;
}

/** Visible for test isolation when verifying npm lookups cleanly. */
export function clearNpmValidationCache(): void {
    validatedPackageCache.clear();
}
