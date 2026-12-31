import path from "path";
import type { NextConfig } from "next";
import { PHASE_PRODUCTION_BUILD } from "next/constants";
import { missingAuthSettings, resolveAuthMethods } from "./lib/auth/mode";

// Ensure NODE_ENV is strictly standard ('production', 'development', or 'test')
// to prevent React development/production dispatcher mismatch and prerender crashes
const env = process.env as Record<string, string | undefined>;
if (env.NODE_ENV && !["production", "development", "test"].includes(env.NODE_ENV.trim().toLowerCase())) {
  env.NODE_ENV = "production";
} else if (env.NODE_ENV) {
  env.NODE_ENV = env.NODE_ENV.trim().toLowerCase();
}

const customDistDir = env.NEXT_DIST_DIR?.trim();
const customTsConfig = env.NEXT_TSCONFIG_PATH?.trim();

const nextConfig: NextConfig = {
  // Fixed at build time, so the server and the browser always agree.
  env: {
    NEXT_PUBLIC_AUTH_METHODS: resolveAuthMethods(env).join(","),
  },
  ...(customDistDir && !customDistDir.includes("..") ? { distDir: customDistDir } : {}),
  ...(customTsConfig && !customTsConfig.includes("..")
    ? { typescript: { tsconfigPath: customTsConfig } }
    : {}),
  turbopack: {
    root: path.resolve(__dirname),
  },
  serverExternalPackages: [
    "@arcjet/next",
  ],
  // Without this, proxy.ts can't tell a prefetch from a visit, and every link on a page costs an Arcjet check.
  skipProxyUrlNormalize: true,
  poweredByHeader: false,
  experimental: {
    // How much of a page request proxy.ts keeps in memory. Just above the 1 MB that a server action may have.
    proxyClientMaxBodySize: "1100kb",
  },
  async headers() {
    return [
      {
        // Previews set a stricter policy of their own.
        source: "/((?!api/sandbox/proxy).*)",
        headers: [
          { key: "Content-Security-Policy", value: "frame-ancestors 'self'; base-uri 'self'; object-src 'none'" },
        ],
      },
      {
        source: "/(.*)",
        headers: [
          { key: "X-Content-Type-Options", value: "nosniff" },
          { key: "Referrer-Policy", value: "strict-origin-when-cross-origin" },
          { key: "X-Frame-Options", value: "SAMEORIGIN" },
          { key: "Strict-Transport-Security", value: "max-age=31536000" },
          { key: "Cross-Origin-Opener-Policy", value: "same-origin-allow-popups" },
        ],
      },
    ];
  },
};

export default function config(phase: string): NextConfig {
  // Stops the build, so a site nobody could sign in to never replaces a working one.
  const missing = phase === PHASE_PRODUCTION_BUILD ? missingAuthSettings(env) : [];
  if (missing.length > 0) {
    throw new Error(`Sign-in is not set up. Add ${missing.join(", ")} and build again.`);
  }
  return nextConfig;
}
