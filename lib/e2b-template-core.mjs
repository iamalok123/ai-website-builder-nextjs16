export const PREWARMED_V1_DEPENDENCIES = {
    react: "^19.0.0",
    "react-dom": "^19.0.0",
    "lucide-react": "^1.16.0",
    clsx: "^2.1.1",
    "tailwind-merge": "^3.0.0",
    express: "^4.21.2",
    cors: "^2.8.5",
};

export const PREWARMED_V2_UI_DEPENDENCIES = {
    "class-variance-authority": "^0.7.1",
    motion: "^12.0.0",
    "@radix-ui/react-dialog": "^1.1.0",
    "@radix-ui/react-tabs": "^1.1.0",
    "@radix-ui/react-dropdown-menu": "^2.1.0",
    "@radix-ui/react-slot": "^1.1.0",
};

export const PREWARMED_V1_DEV_DEPENDENCIES = {
    "@tailwindcss/vite": "^4.0.0",
    "@vitejs/plugin-react": "^4.3.4",
    tailwindcss: "^4.0.0",
    vite: "^6.0.0",
};

/**
 * Shared E2B v2 template definition used by both application builds/tests (`lib/e2b-template.ts`)
 * and CLI template publishing (`scripts/build-e2b-template.mjs`) so pre-warmed packages,
 * Python FastAPI/Flask, Node 22 LTS, and Chromium/Playwright never drift out of sync.
 */
export function buildZephyreTemplateDefinition(TemplateFactory) {
    const basePkg = JSON.stringify(
        {
            name: "zephyre-template-base",
            private: true,
            type: "module",
            dependencies: {
                ...PREWARMED_V1_DEPENDENCIES,
                ...PREWARMED_V2_UI_DEPENDENCIES,
            },
            devDependencies: PREWARMED_V1_DEV_DEPENDENCIES,
        },
        null,
        2
    );
    const pkgB64 = Buffer.from(basePkg, "utf8").toString("base64");

    return TemplateFactory()
        .fromBaseImage()
        .setUser("root")
        .runCmd([
            "apt-get update && apt-get install -y --no-install-recommends curl ca-certificates psmisc python3-pip && rm -rf /var/lib/apt/lists/*",
            "arch=$(uname -m | sed 's/x86_64/x64/;s/aarch64/arm64/'); node_tar=$(curl -fsSL https://nodejs.org/dist/latest-v22.x/SHASUMS256.txt | awk -v a=\"linux-$arch.tar.gz\" '$2 ~ a \"$\" {print $2; exit}'); rm -rf /usr/local/lib/node_modules/npm /usr/local/bin/node /usr/local/bin/npm /usr/local/bin/npx && curl -fsSL \"https://nodejs.org/dist/latest-v22.x/$node_tar\" | tar -xz --strip-components=1 -C /usr/local",
            "node -v",
            "pip3 install --no-cache-dir --break-system-packages fastapi uvicorn jinja2 flask || pip3 install --no-cache-dir fastapi uvicorn jinja2 flask",
            "mkdir -p /opt/zephyre-base /opt/ms-playwright /home/user/app",
            `echo '${pkgB64}' | base64 -d > /opt/zephyre-base/package.json`,
            "cd /opt/zephyre-base && npm install --no-audit --no-fund --legacy-peer-deps && npm cache clean --force",
            "PLAYWRIGHT_BROWSERS_PATH=/opt/ms-playwright npm install -g playwright && PLAYWRIGHT_BROWSERS_PATH=/opt/ms-playwright npx --yes playwright install chromium --with-deps && npm cache clean --force",
            "echo 'zephyre-template-v1' > /opt/zephyre-base/.zephyre-template-v1 && echo 'zephyre-template-v2' > /opt/zephyre-base/.zephyre-template-v2",
            "chown -R user:user /opt/zephyre-base /opt/ms-playwright /home/user/app && chmod -R u+rwX,go+rX /opt/zephyre-base /opt/ms-playwright",
        ])
        .setUser("user")
        .setWorkdir("/home/user/app");
}
