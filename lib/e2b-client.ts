import { NotFoundError, Sandbox, SandboxNotFoundError } from "e2b";
import type { FileData } from "@/types/workspace";
import { sanitizeSandboxPath } from "@/lib/security";
import { STARTER_KIT_FILES } from "@/lib/starter-kit";
import {
    canonicalizeWorkspacePath,
    detectWorkspaceStack,
    toSandboxRelativePath,
} from "@/lib/workspace-paths";
import {
    STANDARD_TAILWIND_CSS,
    STANDARD_VITE_CONFIG,
    ZEPHYRE_ERROR_BRIDGE_SCRIPT,
    ZEPHYRE_HMR_REPORTER_CODE,
    ZEPHYRE_INITIAL_LOADER,
    buildBackendSupervisorCommand,
    buildPythonSupervisorCommand,
    buildViteSupervisorCommand,
    isStandardCompatibleViteConfig,
    NODE_MODULES_READY_CHECK_CMD,
    mergeStandardPackageJson,
    normalizeClientApiUrls,
    normalizeCssForTailwindV4,
    prepareBackendServerFiles,
    stripTailwindCdnScript,
    upgradeErrorBridge,
} from "@/lib/e2b-scripts";

export const E2B_SANDBOX_TIMEOUT_MS = 5 * 60 * 1000; // 5-minute active idle window before auto-pausing to $0
const CROSS_USER_IDLE_PRUNE_AGE_MS = 10 * 60 * 1000;

export function getE2bApiKey(): string {
    const candidateKeys = [
        process.env.E2B_SANDBOX_API_KEY,
        process.env.E2B_API_KEY,
    ].filter((k): k is string => !!k && k.trim().length > 0);

    // E2B API keys start with "e2b_"
    const validKey = candidateKeys.find((k) => k.startsWith("e2b_")) || candidateKeys[0] || "";
    if (!validKey) {
        throw new Error("Missing valid E2B_SANDBOX_API_KEY (must start with 'e2b_')");
    }
    return validKey;
}

/**
 * Pauses the oldest running sandboxes to stay under concurrent limits while scoping
 * pruning to the requesting user's oldest containers first and never terminating
 * another user's recently created active sandbox.
 */
export async function pruneStaleSandboxes(keepCount = 6, ownerId?: string): Promise<number> {
    try {
        const apiKey = getE2bApiKey();
        const paginator = Sandbox.list({ apiKey, query: { state: ["running"] } });
        const items = await paginator.nextItems();
        if (!items || items.length <= keepCount) {
            return 0;
        }

        const now = Date.now();
        const sortedOldestFirst = [...items].sort((a, b) => {
            const timeA = a.startedAt ? new Date(a.startedAt).getTime() : 0;
            const timeB = b.startedAt ? new Date(b.startedAt).getTime() : 0;
            return timeA - timeB;
        });

        const toPruneNeeded = items.length - keepCount;
        const ownedCandidates = ownerId
            ? sortedOldestFirst.filter((s) => s.metadata?.ownerId === ownerId)
            : [];
        const otherAgedCandidates = sortedOldestFirst.filter((s) => {
            if (ownerId && s.metadata?.ownerId === ownerId) return false;
            const startedMs = s.startedAt ? new Date(s.startedAt).getTime() : 0;
            return !startedMs || now - startedMs >= CROSS_USER_IDLE_PRUNE_AGE_MS;
        });

        const toPrune = [...ownedCandidates, ...otherAgedCandidates].slice(0, toPruneNeeded);

        let pruned = 0;
        await Promise.all(
            toPrune.map(async (s) => {
                try {
                    // Paused, not deleted: it may be someone's open preview, and it wakes up when used.
                    await Sandbox.pause(s.sandboxId, { apiKey });
                    pruned++;
                } catch {
                    // Silently ignore already terminated sandboxes
                }
            })
        );

        return pruned;
    } catch (err) {
        console.warn("[E2B Pruner] Failed to prune sandboxes:", err);
        return 0;
    }
}

/** Previews one person can have running at once. More than anyone uses, far below the site's limit of 20. */
const MAX_RUNNING_PER_OWNER = 4;

/**
 * Stops one person from using up every running preview on the site. The oldest are paused, not
 * deleted, so a forgotten tab wakes up again when it is opened.
 */
export async function pauseExtraSandboxes(ownerId: string, newestId: string): Promise<number> {
    try {
        const apiKey = getE2bApiKey();
        const running = await Sandbox.list({
            apiKey,
            query: { metadata: { ownerId }, state: ["running"] },
        }).nextItems();
        const extra = running
            .filter((s) => s.sandboxId !== newestId && s.metadata?.ownerId === ownerId)
            .sort((a, b) => new Date(b.startedAt).getTime() - new Date(a.startedAt).getTime())
            .slice(MAX_RUNNING_PER_OWNER - 1);
        await Promise.allSettled(extra.map((s) => Sandbox.pause(s.sandboxId, { apiKey })));
        return extra.length;
    } catch (err) {
        console.warn("[E2B] Could not pause extra previews:", err instanceof Error ? err.message : err);
        return 0;
    }
}

/**
 * Creates an isolated E2B cloud sandbox instance with public web traffic enabled.
 * Automatically self-heals by pruning stale sandboxes if concurrent limit (20) is approached.
 */
export async function createE2bSandbox(
    timeoutMs = E2B_SANDBOX_TIMEOUT_MS,
    ownerId?: string
): Promise<Sandbox> {
    const apiKey = getE2bApiKey();
    const createConfig = {
        apiKey,
        timeoutMs,
        envs: {
            HOST: "0.0.0.0",
            BACKEND_PORT: "3001",
            NODE_OPTIONS: "--max-old-space-size=384",
        },
        network: {
            allowPublicTraffic: true,
            maskRequestHost: "localhost:${PORT}",
        },
        lifecycle: {
            onTimeout: "pause" as const,
            autoResume: true,
        },
        metadata: {
            app: "zephyre",
            timestamp: new Date().toISOString(),
            ...(ownerId ? { ownerId } : {}),
        },
    };

    const templateId = (process.env.E2B_TEMPLATE_ID ?? "zephyre-web-v1").trim();
    const createSandboxWithFallback = async () => {
        if (templateId) {
            try {
                return await Sandbox.create(templateId, createConfig);
            } catch (tplErr: unknown) {
                const tplMsg = tplErr instanceof Error ? tplErr.message : String(tplErr);
                if (
                    tplErr instanceof SandboxNotFoundError ||
                    tplErr instanceof NotFoundError ||
                    tplMsg.toLowerCase().includes("not found") ||
                    tplMsg.includes("404")
                ) {
                    console.warn(
                        `[E2B] Pre-warmed template "${templateId}" not found, falling back to default base image.`
                    );
                    return await Sandbox.create(createConfig);
                }
                throw tplErr;
            }
        }
        return await Sandbox.create(createConfig);
    };

    const create = async () => {
        const sandbox = await createSandboxWithFallback();
        if (ownerId) void pauseExtraSandboxes(ownerId, sandbox.sandboxId);
        return sandbox;
    };

    try {
        return await create();
    } catch (err: unknown) {
        const msg = err instanceof Error ? err.message : String(err);
        // If concurrent limit or rate limit exceeded, proactively prune stale sandboxes and retry
        if (
            msg.includes("Rate limit exceeded") ||
            msg.includes("maximum number of concurrent") ||
            msg.includes("429")
        ) {
            console.warn(
                "[E2B] Concurrent sandbox limit reached. Automatically pruning stale microVMs and retrying..."
            );
            await pruneStaleSandboxes(6, ownerId);
            await new Promise((res) => setTimeout(res, 500));
            return await create();
        }
        throw err;
    }
}

/**
 * Verifies that the requested E2B sandbox exists and belongs to the signed-in user.
 */
export async function verifySandboxOwnership(
    sandboxId: string,
    owner: { userId: string }
): Promise<"authorized" | "forbidden" | "not_found"> {
    const apiKey = getE2bApiKey();
    try {
        const info = await Sandbox.getInfo(sandboxId, { apiKey });
        const metadataOwner = info?.metadata?.ownerId;
        if (!metadataOwner || metadataOwner !== owner.userId) {
            return "forbidden";
        }
        return "authorized";
    } catch (err: unknown) {
        if (err instanceof SandboxNotFoundError || err instanceof NotFoundError) {
            return "not_found";
        }
        const errMsg = err instanceof Error ? err.message.toLowerCase() : String(err).toLowerCase();
        if (errMsg.includes("not found") || errMsg.includes("404")) {
            return "not_found";
        }
        throw err;
    }
}

/**
 * Re-connects to an existing running sandbox by ID.
 */
export async function connectE2bSandbox(sandboxId: string): Promise<Sandbox> {
    const apiKey = getE2bApiKey();
    return await Sandbox.connect(sandboxId, { apiKey });
}

/**
 * Gracefully pauses a sandbox (preserving filesystem and memory at $0 compute cost).
 */
export async function pauseE2bSandbox(sandboxId: string): Promise<boolean> {
    const apiKey = getE2bApiKey();
    try {
        return await Sandbox.pause(sandboxId, { apiKey });
    } catch {
        return false;
    }
}

/**
 * Gracefully shuts down a sandbox by ID.
 */
export async function killE2bSandbox(sandboxId: string): Promise<boolean> {
    const apiKey = getE2bApiKey();
    try {
        return await Sandbox.kill(sandboxId, { apiKey });
    } catch {
        return false;
    }
}

/**
 * Safely deletes removed workspace files inside `/home/user/app`.
 */
export async function deleteSandboxFiles(
    sandbox: Sandbox,
    deletedPaths: string[],
    baseDir = "/home/user/app"
): Promise<number> {
    const safeTargets: string[] = [];
    for (const rawPath of deletedPaths) {
        const safePath = sanitizeSandboxPath(toSandboxRelativePath(rawPath));
        if (safePath) {
            safeTargets.push(`"${baseDir}/${safePath}"`);
        }
    }
    if (safeTargets.length === 0) return 0;

    await sandbox.commands.run(`rm -f ${safeTargets.join(" ")}`);
    return safeTargets.length;
}

/**
 * Inspects backend (port 3001) or Python (port 3000) process health and tails real crash logs
 * so backend startup errors can surface in the workspace Error Recovery Bar.
 */
export async function readSandboxBackendError(
    sandbox: Sandbox,
    baseDir = "/home/user/app"
): Promise<string | null> {
    try {
        const check = await sandbox.commands.run(
            `if [ -f ${baseDir}/main.py ] || [ -f ${baseDir}/app.py ]; then
                if ! curl -s --max-time 2 http://127.0.0.1:3000/ > /dev/null 2>&1 && [ -s /tmp/app.log ]; then
                    echo "PYTHON_LOG:";
                    tail -n 25 /tmp/app.log 2>&1 | tail -c 8000 || true;
                fi
            else
                if ( [ -f ${baseDir}/server.cjs ] || [ -f ${baseDir}/server.js ] ) && ! curl -s --max-time 2 http://127.0.0.1:3001/ > /dev/null 2>&1 && [ -s /tmp/backend.log ]; then
                    echo "BACKEND_LOG:";
                    tail -n 25 /tmp/backend.log 2>&1 | tail -c 8000 || true;
                elif [ -s /tmp/dev-server.log ]; then
                    VITE_ERR=$(tail -n 60 /tmp/dev-server.log 2>&1 | grep -E "Pre-transform error|Failed to resolve import|Internal server error|SyntaxError|does not provide an export|Transform failed" -A 4 -B 1 | tail -n 25 | tail -c 8000 || true);
                    if [ -n "$VITE_ERR" ]; then
                        echo "VITE_LOG:";
                        printf '%s\n' "$VITE_ERR";
                    fi
                fi
            fi`
        );
        const out = check.stdout?.trim() || "";
        if (!out) return null;
        if (out.startsWith("BACKEND_LOG:")) {
            const snippet = out.slice("BACKEND_LOG:".length).trim();
            return snippet ? `server.js crashed on port 3001:\n${snippet}` : null;
        }
        if (out.startsWith("PYTHON_LOG:")) {
            const snippet = out.slice("PYTHON_LOG:".length).trim();
            return snippet ? `Python app error on port 3000:\n${snippet}` : null;
        }
        if (out.startsWith("VITE_LOG:")) {
            const snippet = out.slice("VITE_LOG:".length).trim();
            return snippet ? `Vite build/transform error on port 3000:\n${snippet}` : null;
        }
        return null;
    } catch {
        return null;
    }
}

/**
 * Writes virtual files to disk inside the sandbox and ensures standard configuration files.
 */
export async function writeFilesToSandbox(
    sandbox: Sandbox,
    fileData: FileData,
    baseDir = "/home/user/app"
): Promise<{ stack: "python" | "react-node"; needsNpmInstall: boolean }> {
    const rawFiles = fileData.files ?? {};
    const stack = detectWorkspaceStack(rawFiles);

    // Normalize paths and store unique file contents (canonical /src/... takes precedence over legacy root aliases)
    const normalizedFiles: Record<string, string> = {};
    const rawEntries = Object.entries(rawFiles).sort(([a], [b]) => {
        const cleanA = a.trim().startsWith("/") ? a.trim() : "/" + a.trim();
        const cleanB = b.trim().startsWith("/") ? b.trim() : "/" + b.trim();
        const aCanon = canonicalizeWorkspacePath(cleanA) === cleanA ? 1 : 0;
        const bCanon = canonicalizeWorkspacePath(cleanB) === cleanB ? 1 : 0;
        return aCanon - bCanon;
    });

    for (const [rawPath, fileObj] of rawEntries) {
        const cleanPath = toSandboxRelativePath(rawPath);
        let code = fileObj?.code ?? "";
        if (cleanPath.endsWith(".jsx") || cleanPath.endsWith(".tsx") || cleanPath.endsWith(".js") || cleanPath.endsWith(".ts")) {
            // Clean up accidental LLM escape artifacts in JSX code (e.g. `\ />` or `\ >`)
            code = code.replace(/\\\s*(\/?>)/g, " $1");
            if (cleanPath.startsWith("src/")) {
                code = normalizeClientApiUrls(code);
            }
        }
        normalizedFiles[cleanPath] = code;
    }

    let needsNpmInstall = true;

    if (stack === "react-node") {
        let hasViteConfig = false;
        for (const [key, code] of Object.entries(normalizedFiles)) {
            if (key === "vite.config.js" || key === "vite.config.ts" || key === "vite.config.mjs") {
                hasViteConfig = true;
                if (!isStandardCompatibleViteConfig(code)) {
                    normalizedFiles[key] = STANDARD_VITE_CONFIG;
                }
            }
        }
        if (!hasViteConfig) {
            normalizedFiles["vite.config.js"] = STANDARD_VITE_CONFIG;
        }

        let indexHtml = normalizedFiles["index.html"] || normalizedFiles["public/index.html"];
        if (!indexHtml) {
            indexHtml = `
<!DOCTYPE html>
<html lang="en">
  <head>
    <meta charset="UTF-8" />
    <meta name="viewport" content="width=device-width, initial-scale=1.0" />
    <title>${fileData.title || "Zephyre App"}</title>
    ${ZEPHYRE_ERROR_BRIDGE_SCRIPT}
  </head>
  <body>
    <div id="root">
      ${ZEPHYRE_INITIAL_LOADER}
    </div>
    <script type="module" src="/src/main.jsx"></script>
  </body>
</html>
`.trim();
            normalizedFiles["index.html"] = indexHtml;
        } else {
            indexHtml = stripTailwindCdnScript(indexHtml);
            if (indexHtml.includes('id="zephyre-error-bridge"')) {
                indexHtml = upgradeErrorBridge(indexHtml);
            } else if (indexHtml.includes("</head>")) {
                indexHtml = indexHtml.replace("</head>", `${ZEPHYRE_ERROR_BRIDGE_SCRIPT}\n</head>`);
            } else {
                indexHtml = `${ZEPHYRE_ERROR_BRIDGE_SCRIPT}\n${indexHtml}`;
            }

            if (indexHtml.includes('<div id="root"></div>')) {
                indexHtml = indexHtml.replace('<div id="root"></div>', `<div id="root">${ZEPHYRE_INITIAL_LOADER}</div>`);
            } else if (indexHtml.includes('<div id="root"> </div>')) {
                indexHtml = indexHtml.replace('<div id="root"> </div>', `<div id="root">${ZEPHYRE_INITIAL_LOADER}</div>`);
            }
            normalizedFiles["index.html"] = indexHtml;
        }
        delete normalizedFiles["public/index.html"];

        if (normalizedFiles["src/index.css"]) {
            normalizedFiles["src/index.css"] = normalizeCssForTailwindV4(normalizedFiles["src/index.css"]);
        } else if (normalizedFiles["index.css"]) {
            normalizedFiles["index.css"] = normalizeCssForTailwindV4(normalizedFiles["index.css"]);
        } else if (!normalizedFiles["src/App.css"] && !normalizedFiles["App.css"]) {
            normalizedFiles["src/index.css"] = STANDARD_TAILWIND_CSS;
        } else if (normalizedFiles["src/App.css"] && !/@tailwind|tailwindcss/.test(normalizedFiles["src/App.css"])) {
            normalizedFiles["src/App.css"] = normalizeCssForTailwindV4(normalizedFiles["src/App.css"]);
        }

        const cssImport = normalizedFiles["src/index.css"]
            ? "import './index.css';\n"
            : normalizedFiles["index.css"]
            ? "import '../index.css';\n"
            : normalizedFiles["src/App.css"]
            ? "import './App.css';\n"
            : normalizedFiles["App.css"]
            ? "import '../App.css';\n"
            : "";

        normalizedFiles["src/main.jsx"] = `
import React, { StrictMode } from 'react';
import ReactDOM from 'react-dom/client';
import App from './App.jsx';
${cssImport}
${ZEPHYRE_HMR_REPORTER_CODE}

const rootElement = document.getElementById('root');
if (rootElement) {
  ReactDOM.createRoot(rootElement).render(
    <StrictMode>
      <ZephyreErrorBoundary>
        <App />
      </ZephyreErrorBoundary>
    </StrictMode>
  );
  zephyreVerifyRenderedRoot(rootElement);
}
`.trim();
        delete normalizedFiles["main.jsx"];

        let isCjsBackend = false;
        if (normalizedFiles["server.js"]) {
            const prepared = prepareBackendServerFiles(normalizedFiles["server.js"]);
            isCjsBackend = prepared.isCjs;
            Object.assign(normalizedFiles, prepared.files);
        }

        const pkgResult = mergeStandardPackageJson(normalizedFiles["package.json"], {
            userDeps: fileData.dependencies ?? {},
            hasServerJs: Boolean(normalizedFiles["server.js"]),
            isCjsBackend,
            ensureTailwindDevDeps: true,
        });
        normalizedFiles["package.json"] = pkgResult.jsonText || "{}";
        needsNpmInstall = pkgResult.needsExtraInstall;
    }

    await sandbox.commands.run(`mkdir -p ${baseDir}/src ${baseDir}/components ${baseDir}/public`);

    const dirs = new Set<string>();
    const safeFiles: Record<string, string> = {};

    for (const [cleanPath, code] of Object.entries(normalizedFiles)) {
        const safePath = sanitizeSandboxPath(cleanPath);
        if (!safePath) continue;
        safeFiles[safePath] = code;

        const lastSlash = safePath.lastIndexOf("/");
        if (lastSlash !== -1) {
            dirs.add(`${baseDir}/${safePath.slice(0, lastSlash)}`);
        }
    }

    if (dirs.size > 0) {
        const dirList = Array.from(dirs).map((d) => `"${d}"`).join(" ");
        await sandbox.commands.run(`mkdir -p ${dirList}`);
    }

    // One batched upload instead of one HTTP request per file: far fewer
    // connections to the sandbox, which matters on slow or lossy networks.
    const entries = Object.entries(safeFiles).map(([safePath, code]) => ({
        path: `${baseDir}/${safePath}`,
        data: code,
    }));
    if (entries.length > 0) {
        await sandbox.files.write(entries);
    }

    return { stack, needsNpmInstall };
}

/**
 * Ensures sufficient Linux swap space (1024MB) is active inside vanilla fallback containers,
 * skipping automatically on pre-warmed 1GB+ containers.
 */
export async function ensureSandboxSwap(sandbox: Sandbox): Promise<void> {
    try {
        await sandbox.commands.run(`
            mem_kb=$(awk '/MemTotal/ {print $2}' /proc/meminfo 2>/dev/null || echo 0)
            if [ -f /opt/zephyre-base/.zephyre-template-v1 ] || [ "$mem_kb" -ge 900000 ]; then
                exit 0
            fi
            if [ ! -f /swapfile ]; then
                sudo fallocate -l 1024M /swapfile 2>/dev/null || sudo dd if=/dev/zero of=/swapfile bs=1M count=1024
                sudo chmod 600 /swapfile
                sudo /sbin/mkswap /swapfile 2>/dev/null || sudo mkswap /swapfile
                sudo /sbin/swapon /swapfile 2>/dev/null || sudo swapon /swapfile
            fi
        `, { timeoutMs: 25_000 });
    } catch (err) {
        console.warn("[E2B] Swap configuration notice:", err);
    }
}

/**
 * Prepares base project directories and hardlinks pre-warmed `node_modules`
 * during speculative sandbox warmup so `start` only writes files and boots Vite.
 */
export async function prewarmSandboxBase(
    sandbox: Sandbox,
    baseDir = "/home/user/app",
    options: { bootServers?: boolean } = {}
): Promise<{ serversWarm: boolean }> {
    await ensureSandboxSwap(sandbox);
    const prep = await sandbox.commands.run(
        `mkdir -p ${baseDir}/src ${baseDir}/components ${baseDir}/public && if [ -d /opt/zephyre-base/node_modules ] && [ ! -d ${baseDir}/node_modules ]; then (cp -al /opt/zephyre-base/node_modules ${baseDir}/node_modules 2>/dev/null || cp -a /opt/zephyre-base/node_modules ${baseDir}/node_modules 2>/dev/null || true); fi; if [ -d ${baseDir}/node_modules/vite ]; then echo ${WARM_BASE_TOKEN}; fi`,
        { timeoutMs: 20_000 }
    );

    // Only on the prebuilt template (dependencies already present): boot Vite and the API on a
    // placeholder app while the AI is still generating, so "start" just swaps files in.
    if (options.bootServers === false || process.env.E2B_WARM_SERVERS === "0") return { serversWarm: false };
    if (!prep?.stdout?.includes(WARM_BASE_TOKEN)) return { serversWarm: false };
    try {
        await writeFilesToSandbox(sandbox, buildWarmPlaceholderFileData(), baseDir);
        await startSandboxApp(sandbox, "react-node", baseDir, { needsNpmInstall: true });
        return { serversWarm: true };
    } catch (err) {
        console.warn("[E2B] Warm server boot skipped:", err instanceof Error ? err.message.slice(0, 200) : err);
        await sandbox.commands.run(`rm -f ${WARM_SERVERS_FLAG}`).catch(() => null);
        return { serversWarm: false };
    }
}

const WARM_BASE_TOKEN = "ZEPHYRE_BASE_READY";
const WARM_SERVERS_TOKEN = "ZEPHYRE_SERVERS_WARM";
/** Present while this sandbox's Vite + API supervisors are running and reusable. */
const WARM_SERVERS_FLAG = "/tmp/zephyre-servers-warm";

/**
 * Minimal app whose imports cover the starter kit's packages, so Vite's dependency
 * pre-bundling is already done when the real files arrive.
 */
export function buildWarmPlaceholderFileData(): FileData {
    const files: Record<string, { code: string }> = {};
    for (const [path, code] of Object.entries(STARTER_KIT_FILES)) files[path] = { code };
    files["/src/App.jsx"] = {
        code: `import { motion } from "motion/react";
import { Sparkles } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Dialog } from "@/components/ui/dialog";
import { Tabs } from "@/components/ui/tabs";
import { Toaster } from "@/components/ui/toast";
import { ThemeToggle } from "@/components/ui/theme-toggle";
import { api } from "@/lib/api";

export default function App() {
  void Dialog; void Tabs; void api;
  return (
    <motion.main className="min-h-screen grid place-items-center bg-background text-foreground">
      <Sparkles className="h-5 w-5" /> <Button>Preparing preview…</Button> <ThemeToggle />
      <Toaster />
    </motion.main>
  );
}
`,
    };
    files["/src/index.css"] = { code: STANDARD_TAILWIND_CSS };
    files["/src/main.jsx"] = {
        code: `import { StrictMode } from "react";
import ReactDOM from "react-dom/client";
import App from "./App.jsx";
import "./index.css";

ReactDOM.createRoot(document.getElementById("root")).render(<StrictMode><App /></StrictMode>);
`,
    };
    files["/index.html"] = {
        code: `<!DOCTYPE html>
<html lang="en"><head><meta charset="UTF-8" /><meta name="viewport" content="width=device-width, initial-scale=1.0" /><title>Preparing preview</title></head>
<body><div id="root"></div><script type="module" src="/src/main.jsx"></script></body></html>`,
    };
    files["/vite.config.js"] = { code: STANDARD_VITE_CONFIG };
    return {
        title: "Preparing preview",
        files,
        dependencies: {
            clsx: "^2.1.1",
            "tailwind-merge": "^3.0.0",
            "lucide-react": "^1.16.0",
            "@radix-ui/react-dialog": "^1.1.0",
            "@radix-ui/react-tabs": "^1.1.0",
            motion: "latest",
            express: "^4.21.2",
            cors: "^2.8.5",
        },
    };
}

/**
 * Boots the dev server or application in the background, hardlinking pre-warmed
 * base packages when available so standard projects boot without cold `npm install`.
 */
export async function startSandboxApp(
    sandbox: Sandbox,
    stack: "python" | "react-node",
    baseDir = "/home/user/app",
    options?: { needsNpmInstall?: boolean }
): Promise<{ previewUrl: string; trafficAccessToken?: string; isPublic: boolean }> {
    await ensureSandboxSwap(sandbox);

    const warmProbe = await sandbox.commands
        .run(`test -f ${WARM_SERVERS_FLAG} && echo ${WARM_SERVERS_TOKEN} || true`)
        .catch(() => null);
    const serversWarm = Boolean(warmProbe?.stdout?.includes(WARM_SERVERS_TOKEN));

    if (stack === "python") {
        if (serversWarm) {
            // The warm placeholder holds port 3000; stop it before the Python app starts.
            await sandbox.commands
                .run(`pkill -f "vite --host 0.0.0.0 --port 300[0]" 2>/dev/null; pkill -f "BACKEND_PORT=3001 [n]ode" 2>/dev/null; (fuser -k 3000/tcp 2>/dev/null || true); (fuser -k 3001/tcp 2>/dev/null || true); rm -f ${WARM_SERVERS_FLAG}; true`)
                .catch(() => null);
        }
        await sandbox.commands.run(
            `cd ${baseDir} && if [ -f /opt/zephyre-base/.zephyre-template-v1 ] && [ ! -s requirements.txt ]; then exit 0; fi; if [ -f requirements.txt ]; then pip install -q -r requirements.txt > /tmp/pip-install.log 2>&1 || true; fi`
        );
        await sandbox.commands.run(buildPythonSupervisorCommand(baseDir));
    } else if (serversWarm) {
        // Vite is already running with deps pre-bundled: install anything new, then reload.
        const install = await sandbox.commands.run(
            `cd ${baseDir} && (${NODE_MODULES_READY_CHECK_CMD} 2>/dev/null && echo DEPS_READY || (npm install --prefer-offline --no-audit --no-fund --legacy-peer-deps > /tmp/npm-install.log 2>&1 || npm install --no-audit --no-fund --force >> /tmp/npm-install.log 2>&1 || echo "NPM_INSTALL_FAILED"))`,
            { timeoutMs: 120_000 }
        );
        if (install.stdout.includes("NPM_INSTALL_FAILED")) {
            const installLog = await sandbox.commands.run("tail -n 30 /tmp/npm-install.log 2>&1 || true").catch(() => null);
            console.error(`[E2B] npm install failed in ${baseDir}:`, installLog?.stdout?.trim() || "");
        }
        const installedNewDeps = !install.stdout.includes("DEPS_READY");
        // Restart the API so it loads the real seed data and routes; restart Vite only when
        // packages were added (it re-runs dependency optimisation on restart).
        await sandbox.commands.run(
            `cd ${baseDir} && pkill -f "BACKEND_PORT=3001 [n]ode" 2>/dev/null; (fuser -k 3001/tcp 2>/dev/null || true); ${
                installedNewDeps ? `pkill -f "vite --host 0.0.0.0 --port 300[0]" 2>/dev/null; (fuser -k 3000/tcp 2>/dev/null || true);` : ""
            } true`
        );
        await sandbox.commands.run(buildBackendSupervisorCommand(baseDir));
        if (installedNewDeps) {
            await sandbox.commands.run(buildViteSupervisorCommand(baseDir));
        }
    } else {
        const needsExtraInstall = options?.needsNpmInstall !== false;
        const installCmd = needsExtraInstall
            ? `cd ${baseDir} && if [ -d /opt/zephyre-base/node_modules ] && [ ! -d ${baseDir}/node_modules ]; then (cp -al /opt/zephyre-base/node_modules ${baseDir}/node_modules 2>/dev/null || cp -a /opt/zephyre-base/node_modules ${baseDir}/node_modules 2>/dev/null || true); fi && (${NODE_MODULES_READY_CHECK_CMD} 2>/dev/null || npm install --prefer-offline --no-audit --no-fund --legacy-peer-deps > /tmp/npm-install.log 2>&1 || npm install --no-audit --no-fund --force >> /tmp/npm-install.log 2>&1 || echo "NPM_INSTALL_FAILED")`
            : `cd ${baseDir} && if [ -d /opt/zephyre-base/node_modules ]; then rm -rf ${baseDir}/node_modules && (cp -al /opt/zephyre-base/node_modules ${baseDir}/node_modules 2>/dev/null || cp -a /opt/zephyre-base/node_modules ${baseDir}/node_modules); else (npm install --no-audit --no-fund --legacy-peer-deps > /tmp/npm-install.log 2>&1 || npm install --no-audit --no-fund --force >> /tmp/npm-install.log 2>&1 || echo "NPM_INSTALL_FAILED"); fi`;

        const installResult = await sandbox.commands.run(installCmd, { timeoutMs: 120_000 });
        if (installResult.stdout.includes("NPM_INSTALL_FAILED")) {
            const installLog = await sandbox.commands
                .run("tail -n 30 /tmp/npm-install.log 2>&1 || true")
                .catch(() => null);
            const logSnippet = installLog?.stdout?.trim() || "";
            console.error(`[E2B] npm install failed in ${baseDir}:`, logSnippet);
            const hasViteBin = await sandbox.commands
                .run(`test -x ${baseDir}/node_modules/.bin/vite && echo OK || true`)
                .catch(() => null);
            if (!hasViteBin?.stdout.includes("OK")) {
                throw new Error(
                    `Sandbox dependency installation failed: ${logSnippet.slice(-400) || "npm install exited with non-zero status"}`
                );
            }
        }
        await sandbox.commands.run(
            `touch /tmp/dev-server.log /tmp/backend.log; (fuser -k 3000/tcp 2>/dev/null || true); (fuser -k 3001/tcp 2>/dev/null || true)`
        );
        await sandbox.commands.run(buildBackendSupervisorCommand(baseDir));
        await sandbox.commands.run(buildViteSupervisorCommand(baseDir));
    }

    let isReady = false;
    const warmCmd =
        stack === "python"
            ? ""
            : `curl -s http://127.0.0.1:3000/@vite/client > /dev/null 2>&1 || true
                    curl -s http://127.0.0.1:3000/src/index.css > /dev/null 2>&1 || true
                    curl -s http://127.0.0.1:3000/src/main.jsx > /dev/null 2>&1 || true
                    curl -s http://127.0.0.1:3000/src/App.jsx > /dev/null 2>&1 || true`;
    try {
        await sandbox.commands.run(
            `for i in $(seq 1 60); do
                if curl -s -f http://127.0.0.1:3000/ > /dev/null 2>&1 || curl -s -f http://localhost:3000/ > /dev/null 2>&1; then
                    ${warmCmd}
                    exit 0
                fi
                sleep 0.5
            done; exit 1`,
            { timeoutMs: 35_000 }
        );
        isReady = true;
    } catch {
        console.warn("[E2B] Dev server initial warm-up notice, executing kickstart...");
        try {
            await sandbox.commands.run(
                stack === "python"
                    ? buildPythonSupervisorCommand(baseDir)
                    : buildViteSupervisorCommand(baseDir)
            );
            await sandbox.commands.run(
                `for i in $(seq 1 20); do
                    if curl -s -f http://127.0.0.1:3000/ > /dev/null 2>&1; then
                        ${warmCmd}
                        exit 0
                    fi
                    sleep 0.5
                done; exit 1`,
                { timeoutMs: 14_000 }
            );
            isReady = true;
        } catch {
            isReady = false;
        }
    }

    if (!isReady) {
        const logFile = stack === "python" ? "/tmp/app.log" : "/tmp/dev-server.log";
        const log = await sandbox.commands.run(`tail -n 25 ${logFile} 2>&1 || true`).catch(() => null);
        const logText = log?.stdout?.trim() || "";
        throw new Error(`Development server failed to boot on port 3000: ${logText.slice(0, 300) || "Port 3000 connection refused"}`);
    }

    if (stack !== "python") {
        await sandbox.commands.run(`touch ${WARM_SERVERS_FLAG}`).catch(() => null);
    }

    const host = sandbox.getHost(3000);
    const trafficAccessToken = sandbox.trafficAccessToken;
    return {
        previewUrl: `https://${host}`,
        trafficAccessToken,
        isPublic: !trafficAccessToken,
    };
}

export interface SandboxVisualMetrics {
    desktopWidth: number;
    desktopScrollWidth: number;
    desktopOverflowPx: number;
    mobileWidth: number;
    mobileScrollWidth: number;
    mobileOverflowPx: number;
    emptyRoot: boolean;
    brokenImageCount: number;
    bodyBg: string;
    bodyColor: string;
    h1FontSize: string;
    consoleErrors: string[];
}

export interface SandboxScreenshotResult {
    desktopBase64: string;
    mobileBase64: string;
    mimeType: "image/jpeg";
    metrics: SandboxVisualMetrics;
}

const SANDBOX_PLAYWRIGHT_AUDIT_CJS = `
const { chromium } = require("playwright");

(async () => {
  const consoleErrors = [];
  const browser = await chromium.launch({
    headless: true,
    args: [
      "--no-sandbox",
      "--disable-setuid-sandbox",
      "--disable-dev-shm-usage",
      "--disable-gpu",
      "--no-zygote",
    ],
  });

  try {
    const context = await browser.newContext({
      viewport: { width: 1440, height: 900 },
      deviceScaleFactor: 1,
    });
    const page = await context.newPage();
    page.on("pageerror", (err) => consoleErrors.push(String(err.message || err).slice(0, 180)));
    page.on("console", (msg) => {
      if (msg.type() === "error") {
        consoleErrors.push(String(msg.text()).slice(0, 180));
      }
    });

    const navResponse = await page.goto("http://127.0.0.1:3000/", {
      waitUntil: "domcontentloaded",
      timeout: 15000,
    });
    if (navResponse && navResponse.status() >= 500) {
      throw new Error("Preview server returned HTTP " + navResponse.status());
    }
    await page.waitForLoadState("load", { timeout: 5000 }).catch(() => {});
    await page.waitForLoadState("networkidle", { timeout: 3000 }).catch(() => {});
    await page
      .evaluate(() =>
        document.fonts
          ? Promise.race([document.fonts.ready, new Promise((r) => setTimeout(r, 1500))])
          : Promise.resolve()
      )
      .catch(() => {});
    await page.waitForTimeout(450);

    const desktopMetrics = await page.evaluate(() => {
      const root = document.getElementById("root") || document.body;
      const bodyStyle = getComputedStyle(document.body);
      const h1 = document.querySelector("h1");
      const h1Style = h1 ? getComputedStyle(h1) : null;
      const imgs = Array.from(document.querySelectorAll("img"));
      const brokenImageCount = imgs.filter((img) => img.complete && img.naturalWidth === 0).length;
      return {
        desktopWidth: window.innerWidth,
        desktopScrollWidth: document.documentElement.scrollWidth,
        desktopOverflowPx: Math.max(0, document.documentElement.scrollWidth - window.innerWidth),
        emptyRoot: !root || root.innerText.trim().length < 8,
        brokenImageCount,
        bodyBg: bodyStyle.backgroundColor || "",
        bodyColor: bodyStyle.color || "",
        h1FontSize: h1Style ? h1Style.fontSize : "",
      };
    });

    const desktopBuf = await page.screenshot({ type: "jpeg", quality: 72, fullPage: false });

    await page.setViewportSize({ width: 375, height: 812 });
    await page.waitForTimeout(350);

    const mobileMetrics = await page.evaluate(() => ({
      mobileWidth: window.innerWidth,
      mobileScrollWidth: document.documentElement.scrollWidth,
      mobileOverflowPx: Math.max(0, document.documentElement.scrollWidth - window.innerWidth),
    }));

    const mobileBuf = await page.screenshot({ type: "jpeg", quality: 72, fullPage: false });

    const payload = {
      desktopBase64: desktopBuf.toString("base64"),
      mobileBase64: mobileBuf.toString("base64"),
      mimeType: "image/jpeg",
      metrics: {
        ...desktopMetrics,
        ...mobileMetrics,
        consoleErrors: consoleErrors.slice(0, 8),
      },
    };
    process.stdout.write("\\n__ZEPHYRE_AUDIT_JSON__" + JSON.stringify(payload) + "__END_ZEPHYRE_AUDIT_JSON__\\n");
  } finally {
    await browser.close().catch(() => {});
  }
})().catch((err) => {
  console.error("AUDIT_ERROR:", err && err.message ? err.message : String(err));
  process.exit(1);
});
`;

function extractCommandErrorDetails(err: unknown): string {
    if (!err || typeof err !== "object") return String(err || "");
    const e = err as {
        message?: string;
        result?: { stderr?: string; stdout?: string; exitCode?: number };
    };
    return [e.result?.stderr, e.result?.stdout, e.message]
        .filter((s): s is string => typeof s === "string" && s.trim().length > 0)
        .join("\n")
        .trim();
}

function isPlaywrightBootstrapNeeded(errorText: string): boolean {
    return /cannot find module ['"]playwright['"]|executable doesn't exist|error while loading shared libraries|libnspr4|libnss3|libgbm|exitCode=127/i.test(
        errorText
    );
}

/**
 * Captures real desktop (1440x900) and mobile (375x812) browser screenshots + layout metrics
 * directly inside the E2B sandbox without running Chromium inside the Next.js server host.
 * If running against an un-rebuilt sandbox missing Playwright or OS Chromium shared libraries
 * (`libnspr4.so`, `libnss3.so`), automatically installs them as `root` once and retries.
 */
export async function captureSandboxScreenshots(
    sandbox: Sandbox,
    options?: { allowLazyInstall?: boolean }
): Promise<SandboxScreenshotResult> {
    const allowLazyInstall = options?.allowLazyInstall !== false;
    const scriptPath = "/tmp/zephyre-audit.cjs";

    await sandbox.files.write(scriptPath, SANDBOX_PLAYWRIGHT_AUDIT_CJS);
    try {
        const runAuditCmd = `
if [ -d /opt/ms-playwright ] && [ "\$(ls -A /opt/ms-playwright 2>/dev/null)" ]; then
  export PLAYWRIGHT_BROWSERS_PATH="/opt/ms-playwright"
else
  export PLAYWRIGHT_BROWSERS_PATH="/tmp/ms-playwright"
fi
export NODE_PATH="/usr/local/lib/node_modules:/opt/zephyre-playwright/node_modules:/tmp/pw-audit/node_modules"
PORT_OK=0
for i in \$(seq 1 8); do
  if curl -s -f http://127.0.0.1:3000/ >/dev/null 2>&1; then
    PORT_OK=1
    break
  fi
  sleep 0.5
done
if [ "$PORT_OK" -ne 1 ]; then
  echo "AUDIT_ERROR: Preview server is not responding on port 3000." >&2
  exit 1
fi
node ${scriptPath}
`;

        const parseAuditResult = (stdout: string, stderr: string): SandboxScreenshotResult => {
            const startToken = "__ZEPHYRE_AUDIT_JSON__";
            const endToken = "__END_ZEPHYRE_AUDIT_JSON__";
            const startIdx = stdout.indexOf(startToken);
            const endIdx = stdout.indexOf(endToken, startIdx + startToken.length);
            if (startIdx === -1 || endIdx === -1) {
                throw new Error(
                    `Visual audit failed to return screenshot payload: ${(stderr || stdout).slice(-400)}`
                );
            }
            const jsonStr = stdout.slice(startIdx + startToken.length, endIdx);
            return JSON.parse(jsonStr) as SandboxScreenshotResult;
        };

        try {
            const res = await sandbox.commands.run(runAuditCmd, { timeoutMs: 45_000 });
            return parseAuditResult(res.stdout || "", res.stderr || "");
        } catch (firstErr: unknown) {
            const details = extractCommandErrorDetails(firstErr);
            if (!allowLazyInstall || !isPlaywrightBootstrapNeeded(details)) {
                const auditLine = details
                    .split("\n")
                    .find((l) => l.includes("AUDIT_ERROR:"))
                    ?.trim();
                throw new Error(auditLine || details.slice(-400) || "Visual audit execution failed");
            }

            const rootBootstrapCmd = `
set -e
export DEBIAN_FRONTEND=noninteractive
LOG_FILE="/var/log/zephyre-pw-install.log"
rm -f /tmp/pw-install.log "$LOG_FILE"
: > "$LOG_FILE"

BROWSERS_DIR="/opt/ms-playwright"
if [ -d /opt/ms-playwright ] && [ "\$(ls -A /opt/ms-playwright 2>/dev/null)" ]; then
  BROWSERS_DIR="/opt/ms-playwright"
elif [ -d /tmp/ms-playwright ] && [ "\$(ls -A /tmp/ms-playwright 2>/dev/null)" ]; then
  BROWSERS_DIR="/tmp/ms-playwright"
fi
mkdir -p /opt/zephyre-playwright "$BROWSERS_DIR"
export PLAYWRIGHT_BROWSERS_PATH="$BROWSERS_DIR"
export NODE_PATH="/usr/local/lib/node_modules:/opt/zephyre-playwright/node_modules:/tmp/pw-audit/node_modules"

if ! node -e "require.resolve('playwright')" >/dev/null 2>&1; then
  npm --prefix /opt/zephyre-playwright install --no-save --no-audit --no-fund playwright >>"$LOG_FILE" 2>&1 || {
    tail -n 35 "$LOG_FILE" >&2
    exit 1
  }
fi

PW_BIN="/usr/local/bin/playwright"
if [ -x /opt/zephyre-playwright/node_modules/.bin/playwright ]; then
  PW_BIN="/opt/zephyre-playwright/node_modules/.bin/playwright"
elif [ -x /tmp/pw-audit/node_modules/.bin/playwright ]; then
  PW_BIN="/tmp/pw-audit/node_modules/.bin/playwright"
fi

if ! node -e "const { chromium } = require('playwright'); (async () => { const b = await chromium.launch({ headless: true, args: ['--no-sandbox', '--disable-setuid-sandbox', '--disable-dev-shm-usage'] }); await b.close(); })().catch(() => process.exit(1));" 2>/dev/null; then
  "$PW_BIN" install-deps chromium >>"$LOG_FILE" 2>&1 || true
  if ! node -e "const { chromium } = require('playwright'); (async () => { const b = await chromium.launch({ headless: true, args: ['--no-sandbox', '--disable-setuid-sandbox', '--disable-dev-shm-usage'] }); await b.close(); })().catch(() => process.exit(1));" 2>/dev/null; then
    (
      "$PW_BIN" install chromium >>"$LOG_FILE" 2>&1 &&
      "$PW_BIN" install-deps chromium >>"$LOG_FILE" 2>&1
    ) || "$PW_BIN" install --with-deps chromium >>"$LOG_FILE" 2>&1 || {
      tr '\\r' '\\n' < "$LOG_FILE" | tail -n 35 >&2
      exit 1
    }
  fi
fi
chown -R user:user /opt/zephyre-playwright "$BROWSERS_DIR" 2>/dev/null || true
if [ -d /tmp/pw-audit ]; then chown -R user:user /tmp/pw-audit 2>/dev/null || true; fi
`;

            await sandbox.commands.run(rootBootstrapCmd, {
                user: "root",
                timeoutMs: 180_000,
            });

            const retryRes = await sandbox.commands.run(runAuditCmd, { timeoutMs: 45_000 });
            return parseAuditResult(retryRes.stdout || "", retryRes.stderr || "");
        }
    } catch (err: unknown) {
        const msg = extractCommandErrorDetails(err);
        if (err instanceof Error && msg === err.message) {
            throw err;
        }
        throw new Error(msg.slice(-450) || "Visual audit screenshot capture failed");
    } finally {
        await sandbox.commands.run(`rm -f ${scriptPath}`).catch(() => {});
    }
}
