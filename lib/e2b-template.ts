import { Template } from "e2b";
import {
    PREWARMED_BASE_DEPENDENCIES,
    PREWARMED_BASE_DEV_DEPENDENCIES,
} from "@/lib/e2b-scripts";

export const ZEPHYRE_TEMPLATE_NAME = "zephyre-web-v1";

/**
 * Defines a pre-warmed E2B v2 template on `e2bdev/base` upgraded to Node 22 LTS with
 * React 19, Vite, Tailwind CSS v4 (@tailwindcss/vite), Express, and Python FastAPI/Uvicorn
 * pre-installed so sandboxes boot without swap creation or cold npm install delays.
 */
export function buildZephyreE2bTemplate() {
    const basePkg = JSON.stringify(
        {
            name: "zephyre-template-base",
            private: true,
            type: "module",
            dependencies: PREWARMED_BASE_DEPENDENCIES,
            devDependencies: PREWARMED_BASE_DEV_DEPENDENCIES,
        },
        null,
        2
    );
    const pkgB64 = Buffer.from(basePkg, "utf8").toString("base64");

    return Template()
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
}
