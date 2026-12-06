#!/usr/bin/env node
import "dotenv/config";
import { Template, defaultBuildLogger } from "e2b";

const BASE_DEPENDENCIES = {
    react: "^19.0.0",
    "react-dom": "^19.0.0",
    "lucide-react": "^1.16.0",
    clsx: "^2.1.1",
    "tailwind-merge": "^3.0.0",
    express: "^4.21.2",
    cors: "^2.8.5",
};

const BASE_DEV_DEPENDENCIES = {
    "@tailwindcss/vite": "^4.0.0",
    "@vitejs/plugin-react": "^4.3.4",
    tailwindcss: "^4.0.0",
    vite: "^6.0.0",
};

async function main() {
    const apiKey =
        process.env.E2B_SANDBOX_API_KEY?.trim() || process.env.E2B_API_KEY?.trim();
    if (!apiKey) {
        console.error("Missing E2B_SANDBOX_API_KEY in environment.");
        process.exit(1);
    }

    const templateName = process.env.E2B_TEMPLATE_NAME?.trim() || "zephyre-web-v1";
    const basePkg = JSON.stringify(
        {
            name: "zephyre-template-base",
            private: true,
            type: "module",
            dependencies: BASE_DEPENDENCIES,
            devDependencies: BASE_DEV_DEPENDENCIES,
        },
        null,
        2
    );
    const pkgB64 = Buffer.from(basePkg, "utf8").toString("base64");

    const template = Template()
        .fromBaseImage()
        .setUser("root")
        .runCmd([
            "apt-get update && apt-get install -y --no-install-recommends curl ca-certificates psmisc python3-pip && rm -rf /var/lib/apt/lists/*",
            "arch=$(uname -m | sed 's/x86_64/x64/;s/aarch64/arm64/'); node_tar=$(curl -fsSL https://nodejs.org/dist/latest-v22.x/SHASUMS256.txt | awk -v a=\"linux-$arch.tar.gz\" '$2 ~ a \"$\" {print $2; exit}'); rm -rf /usr/local/lib/node_modules/npm /usr/local/bin/node /usr/local/bin/npm /usr/local/bin/npx && curl -fsSL \"https://nodejs.org/dist/latest-v22.x/$node_tar\" | tar -xz --strip-components=1 -C /usr/local",
            "node -v",
            "pip3 install --no-cache-dir --break-system-packages fastapi uvicorn jinja2 flask || pip3 install --no-cache-dir fastapi uvicorn jinja2 flask",
            "mkdir -p /opt/zephyre-base /home/user/app",
            `echo '${pkgB64}' | base64 -d > /opt/zephyre-base/package.json`,
            "cd /opt/zephyre-base && npm install --no-audit --no-fund --legacy-peer-deps && npm cache clean --force",
            "echo 'zephyre-template-v1' > /opt/zephyre-base/.zephyre-template-v1",
            "chown -R user:user /opt/zephyre-base /home/user/app && chmod -R u+rwX,go+rX /opt/zephyre-base",
        ])
        .setUser("user")
        .setWorkdir("/home/user/app");

    console.log(`Building E2B template "${templateName}"...`);
    const info = await Template.build(template, templateName, {
        apiKey,
        cpuCount: 2,
        memoryMB: 1024,
        onBuildLogs: defaultBuildLogger(),
    });

    console.log("\nTemplate built successfully!");
    console.log(`Set E2B_TEMPLATE_ID=${info.templateId || templateName} in your environment.`);
}

main().catch((err) => {
    console.error("Template build failed:", err);
    process.exit(1);
});
