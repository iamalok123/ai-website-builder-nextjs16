const BUILTIN_SAFE_PACKAGES = new Set([
    "react",
    "react-dom",
    "lucide-react",
    "clsx",
    "tailwind-merge",
    "@vitejs/plugin-react",
    "vite",
    "express",
    "cors",
]);

const VALID_NPM_PACKAGE_NAME_REGEX =
    /^(?:@[a-z0-9-~][a-z0-9-._~]*\/)?[a-z0-9-~][a-z0-9-._~]*$/i;

const validatedPackageCache = new Map<string, boolean>();

function encodePackagePath(pkg: string): string {
    return pkg
        .trim()
        .split("/")
        .map((segment) => encodeURIComponent(segment))
        .join("/");
}

/**
 * Validates npm dependency names against https://registry.npmjs.org so
 * hallucinated packages cannot break container builds.
 */
export async function validateDependencies(
    deps: Record<string, string>
): Promise<Record<string, string>> {
    const valid: Record<string, string> = {};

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
            if (cached === true) {
                valid[pkg] = version;
                return;
            }
            if (cached === false) {
                return;
            }

            try {
                const encodedPath = encodePackagePath(pkg);
                const res = await fetch(`https://registry.npmjs.org/${encodedPath}/latest`, {
                    signal: AbortSignal.timeout(2500),
                });
                if (res.ok) {
                    validatedPackageCache.set(pkg, true);
                    valid[pkg] = version;
                } else if (res.status === 404) {
                    validatedPackageCache.set(pkg, false);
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
