import path from "path";
import type { NextConfig } from "next";
import { resolveAuthSetup } from "./lib/auth/mode";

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

const authSetup = resolveAuthSetup(env);

const nextConfig: NextConfig = {
  // Fixed at build time, so the server, the proxy and the browser always agree.
  env: {
    NEXT_PUBLIC_AUTH_PROVIDER: authSetup.provider,
    NEXT_PUBLIC_AUTH_METHODS: authSetup.methods.join(","),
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
  async headers() {
    return [
      {
        source: "/(.*)",
        headers: [
          { key: "X-Content-Type-Options", value: "nosniff" },
          { key: "Referrer-Policy", value: "strict-origin-when-cross-origin" },
          { key: "X-Frame-Options", value: "SAMEORIGIN" },
        ],
      },
    ];
  },
};

export default nextConfig;
