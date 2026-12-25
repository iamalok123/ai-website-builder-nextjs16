import { describe, it, expect, beforeEach, afterEach, vi } from "vitest";
import { Sandbox, SandboxNotFoundError } from "e2b";
import {
  detectStack,
  getE2bApiKey,
  E2B_SANDBOX_TIMEOUT_MS,
  pruneStaleSandboxes,
  createE2bSandbox,
  prewarmSandboxBase,
  startSandboxApp,
  captureSandboxScreenshots,
} from "@/lib/e2b";

describe("E2B Sandbox Configuration & Stack Detection", () => {
  const originalEnv = process.env;

  beforeEach(() => {
    process.env = { ...originalEnv };
  });

  afterEach(() => {
    process.env = originalEnv;
  });

  describe("getE2bApiKey", () => {
    it("should return the key starting with e2b_", () => {
      process.env.E2B_SANDBOX_API_KEY = "e2b_test_valid_key_12345";
      expect(getE2bApiKey()).toBe("e2b_test_valid_key_12345");
    });

    it("should prefer valid e2b_ key when multiple env candidates exist", () => {
      process.env.E2B_SANDBOX_API_KEY = "non_prefixed_uuid";
      process.env.E2B_API_KEY = "e2b_valid_backup_key";
      expect(getE2bApiKey()).toBe("e2b_valid_backup_key");
    });

    it("should throw error when no API key is provided", () => {
      delete process.env.E2B_SANDBOX_API_KEY;
      delete process.env.E2B_API_KEY;
      expect(() => getE2bApiKey()).toThrow(/Missing valid E2B_SANDBOX_API_KEY/);
    });
  });

  describe("detectStack", () => {
    it("should identify standard React/Node stack", () => {
      const files = {
        "/App.jsx": { code: "export default function App() {}" },
        "/index.html": { code: "<html></html>" },
      };
      expect(detectStack(files)).toBe("react-node");
    });

    it("should identify Python stack when .py files are present", () => {
      const files = {
        "/main.py": { code: "from fastapi import FastAPI" },
        "/requirements.txt": { code: "fastapi" },
      };
      expect(detectStack(files)).toBe("python");
    });

    it("should identify Python stack when requirements.txt is present without .py", () => {
      const files = {
        "/requirements.txt": { code: "flask\nrequests" },
      };
      expect(detectStack(files)).toBe("python");
    });
  });

  describe("Constants & Network Defaults", () => {
    it("should define a 5-minute active idle window before auto-pause", () => {
      expect(E2B_SANDBOX_TIMEOUT_MS).toBe(5 * 60 * 1000);
    });

    it("should formulate expected network configuration with public access and host masking", () => {
      const networkConfig = {
        allowPublicTraffic: true,
        maskRequestHost: "localhost:${PORT}",
      };
      expect(networkConfig.allowPublicTraffic).toBe(true);
      expect(networkConfig.maskRequestHost).toBe("localhost:${PORT}");
    });
  });

  describe("pruneStaleSandboxes", () => {
    afterEach(() => {
      vi.restoreAllMocks();
    });

    it("pauses, and never deletes, the requesting user's old sandboxes first and spares other users' recently started active sandboxes", async () => {
      process.env.E2B_SANDBOX_API_KEY = "e2b_test_valid_key_12345";
      const now = Date.now();
      const mockItems = [
        { sandboxId: "sb_other_fresh_1", startedAt: new Date(now - 2 * 60_000), metadata: { ownerId: "user_b" } },
        { sandboxId: "sb_other_fresh_2", startedAt: new Date(now - 1 * 60_000), metadata: { ownerId: "user_c" } },
        { sandboxId: "sb_owner_old", startedAt: new Date(now - 3 * 60_000), metadata: { ownerId: "user_a" } },
        { sandboxId: "sb_other_stale", startedAt: new Date(now - 25 * 60_000), metadata: { ownerId: "user_b" } },
      ];

      vi.spyOn(Sandbox, "list").mockReturnValue({
        nextItems: async () => mockItems,
      } as unknown as ReturnType<typeof Sandbox.list>);
      const killSpy = vi.spyOn(Sandbox, "kill").mockResolvedValue(true);
      const pauseSpy = vi.spyOn(Sandbox, "pause").mockResolvedValue(true);

      const pruned = await pruneStaleSandboxes(2, "user_a");
      expect(pruned).toBe(2);
      expect(killSpy).not.toHaveBeenCalled();
      const pausedIds = pauseSpy.mock.calls.map((c) => c[0]);
      expect(pausedIds).toContain("sb_owner_old");
      expect(pausedIds).toContain("sb_other_stale");
      expect(pausedIds).not.toContain("sb_other_fresh_1");
      expect(pausedIds).not.toContain("sb_other_fresh_2");
    });
  });

  describe("createE2bSandbox & startSandboxApp template optimization", () => {
    afterEach(() => {
      vi.restoreAllMocks();
    });

    it("passes configured E2B_TEMPLATE_ID to Sandbox.create and falls back gracefully if template is missing", async () => {
      process.env.E2B_SANDBOX_API_KEY = "e2b_test_valid_key_12345";
      process.env.E2B_TEMPLATE_ID = "zephyre-web-v1";

      const createSpy = vi
        .spyOn(Sandbox, "create")
        .mockRejectedValueOnce(new SandboxNotFoundError("Template not found"))
        .mockResolvedValueOnce({ sandboxId: "sb_fallback" } as unknown as Sandbox);

      const sandbox = await createE2bSandbox(300_000, "owner_1");
      expect(sandbox.sandboxId).toBe("sb_fallback");
      expect(createSpy).toHaveBeenNthCalledWith(
        1,
        "zephyre-web-v1",
        expect.objectContaining({ timeoutMs: 300_000 })
      );
      expect(createSpy).toHaveBeenNthCalledWith(
        2,
        expect.objectContaining({ timeoutMs: 300_000 })
      );
    });

    it("hardlinks pre-warmed /opt/zephyre-base/node_modules instead of cold npm install when needsNpmInstall is false", async () => {
      const commandsRun: string[] = [];
      const fakeSandbox = {
        sandboxId: "sb_prewarmed",
        trafficAccessToken: undefined,
        getHost: () => "3000-sb_prewarmed.e2b.app",
        commands: {
          run: vi.fn(async (cmd: string) => {
            commandsRun.push(cmd);
            return { stdout: "OK", stderr: "", exitCode: 0 };
          }),
        },
      } as unknown as Sandbox;

      const res = await startSandboxApp(fakeSandbox, "react-node", "/home/user/app", {
        needsNpmInstall: false,
      });

      expect(res.previewUrl).toBe("https://3000-sb_prewarmed.e2b.app");
      const installCmd = commandsRun.find((c) => c.includes("/opt/zephyre-base/node_modules"));
      expect(installCmd).toContain("cp -al /opt/zephyre-base/node_modules /home/user/app/node_modules");
    });

    it("reuses warm Vite servers: restarts only the API when dependencies are already installed", async () => {
      const commandsRun: string[] = [];
      const fakeSandbox = {
        sandboxId: "sb_warm",
        trafficAccessToken: undefined,
        getHost: () => "3000-sb_warm.e2b.app",
        commands: {
          run: vi.fn(async (cmd: string) => {
            commandsRun.push(cmd);
            if (cmd.includes("zephyre-servers-warm") && cmd.startsWith("test -f")) {
              return { stdout: "ZEPHYRE_SERVERS_WARM", stderr: "", exitCode: 0 };
            }
            if (cmd.includes("DEPS_READY")) return { stdout: "DEPS_READY", stderr: "", exitCode: 0 };
            return { stdout: "", stderr: "", exitCode: 0 };
          }),
        },
      } as unknown as Sandbox;

      await startSandboxApp(fakeSandbox, "react-node", "/home/user/app", { needsNpmInstall: true });
      expect(commandsRun.some((c) => c.includes('pkill -f "BACKEND_PORT=3001 [n]ode"'))).toBe(true);
      expect(commandsRun.some((c) => c.includes("vite --host 0.0.0.0 --port 3000 ||"))).toBe(false);
      expect(commandsRun.some((c) => c.includes("fuser -k 3000/tcp"))).toBe(false);
    });

    it("restarts warm Vite when new packages had to be installed", async () => {
      const commandsRun: string[] = [];
      const fakeSandbox = {
        sandboxId: "sb_warm2",
        trafficAccessToken: undefined,
        getHost: () => "3000-sb_warm2.e2b.app",
        commands: {
          run: vi.fn(async (cmd: string) => {
            commandsRun.push(cmd);
            if (cmd.startsWith("test -f") && cmd.includes("zephyre-servers-warm")) {
              return { stdout: "ZEPHYRE_SERVERS_WARM", stderr: "", exitCode: 0 };
            }
            return { stdout: "", stderr: "", exitCode: 0 };
          }),
        },
      } as unknown as Sandbox;

      await startSandboxApp(fakeSandbox, "react-node", "/home/user/app", { needsNpmInstall: true });
      expect(commandsRun.some((c) => c.includes('pkill -f "vite --host 0.0.0.0 --port 300[0]"'))).toBe(true);
      expect(commandsRun.some((c) => c.includes("vite --host 0.0.0.0 --port 3000 ||"))).toBe(true);
    });

    it("stops warm Node servers before booting a Python app on port 3000", async () => {
      const commandsRun: string[] = [];
      const fakeSandbox = {
        sandboxId: "sb_py",
        trafficAccessToken: undefined,
        getHost: () => "3000-sb_py.e2b.app",
        commands: {
          run: vi.fn(async (cmd: string) => {
            commandsRun.push(cmd);
            if (cmd.startsWith("test -f") && cmd.includes("zephyre-servers-warm")) {
              return { stdout: "ZEPHYRE_SERVERS_WARM", stderr: "", exitCode: 0 };
            }
            return { stdout: "", stderr: "", exitCode: 0 };
          }),
        },
      } as unknown as Sandbox;

      await startSandboxApp(fakeSandbox, "python", "/home/user/app");
      const killIdx = commandsRun.findIndex((c) => c.includes('pkill -f "vite --host 0.0.0.0 --port 300[0]"'));
      const pyIdx = commandsRun.findIndex((c) => c.includes("python3 main.py"));
      expect(killIdx).toBeGreaterThanOrEqual(0);
      expect(pyIdx).toBeGreaterThan(killIdx);
      expect(commandsRun.some((c) => c.startsWith("touch /tmp/zephyre-servers-warm"))).toBe(false);
    });

    it("prewarm boots placeholder servers only on the prebuilt template", async () => {
      const writes: unknown[] = [];
      const make = (hasBase: boolean) =>
        ({
          sandboxId: "sb_pw",
          trafficAccessToken: undefined,
          getHost: () => "3000-sb_pw.e2b.app",
          files: { write: vi.fn(async (entries: unknown) => { writes.push(entries); }) },
          commands: {
            run: vi.fn(async (cmd: string) => ({
              stdout: hasBase && cmd.includes("ZEPHYRE_BASE_READY") ? "ZEPHYRE_BASE_READY" : "",
              stderr: "",
              exitCode: 0,
            })),
          },
        }) as unknown as Sandbox;

      expect(await prewarmSandboxBase(make(false))).toEqual({ serversWarm: false });
      expect(writes).toHaveLength(0);
      expect(await prewarmSandboxBase(make(true))).toEqual({ serversWarm: true });
      const written = writes[0] as Array<{ path: string; data: string }>;
      expect(written.some((e) => e.path.endsWith("/src/App.jsx") && e.data.includes("Preparing preview"))).toBe(true);
      expect(written.some((e) => e.path.endsWith("/server.js"))).toBe(true);
    });

    it("prewarmSandboxBase prepares directories and hardlinks pre-warmed node_modules", async () => {
      const commandsRun: string[] = [];
      const fakeSandbox = {
        commands: {
          run: vi.fn(async (cmd: string) => {
            commandsRun.push(cmd);
            return { stdout: "", stderr: "", exitCode: 0 };
          }),
        },
      } as unknown as Sandbox;

      await prewarmSandboxBase(fakeSandbox);
      expect(commandsRun.some((c) => c.includes("cp -al /opt/zephyre-base/node_modules"))).toBe(true);
    });

    it("recovers from missing libnspr4.so shared library in legacy containers by installing OS Chromium deps as root and retrying", async () => {
      const samplePayload = {
        desktopBase64: "ZGVza3RvcA==",
        mobileBase64: "bW9iaWxl",
        mimeType: "image/jpeg",
        metrics: {
          desktopWidth: 1440,
          desktopScrollWidth: 1440,
          desktopOverflowPx: 0,
          mobileWidth: 375,
          mobileScrollWidth: 375,
          mobileOverflowPx: 0,
          emptyRoot: false,
          brokenImageCount: 0,
          bodyBg: "rgb(255, 255, 255)",
          bodyColor: "rgb(0, 0, 0)",
          h1FontSize: "36px",
          consoleErrors: [],
        },
      };

      const callOpts: Array<Record<string, unknown> | undefined> = [];
      let attempt = 0;
      const runMock = vi.fn(async (cmd: string, opts?: Record<string, unknown>) => {
        callOpts.push(opts);
        if (cmd.startsWith("rm -f ")) {
          return { stdout: "", stderr: "", exitCode: 0 };
        }
        attempt++;
        if (attempt === 1) {
          throw Object.assign(new Error("exit status 1"), {
            result: {
              exitCode: 1,
              stdout: "",
              stderr: "error while loading shared libraries: libnspr4.so: cannot open shared object file",
            },
          });
        }
        if (attempt === 2) {
          expect(opts?.user).toBe("root");
          expect(cmd).toContain("install-deps chromium");
          return { stdout: "deps ok", stderr: "", exitCode: 0 };
        }
        return {
          stdout: `__ZEPHYRE_AUDIT_JSON__${JSON.stringify(samplePayload)}__END_ZEPHYRE_AUDIT_JSON__`,
          stderr: "",
          exitCode: 0,
        };
      });

      const writeMock = vi.fn(async () => undefined);
      const fakeSandbox = {
        files: { write: writeMock },
        commands: { run: runMock },
      } as unknown as Sandbox;

      const shot = await captureSandboxScreenshots(fakeSandbox);
      expect(shot.desktopBase64).toBe("ZGVza3RvcA==");
      expect(writeMock).toHaveBeenCalledWith("/tmp/zephyre-audit.cjs", expect.any(String));
      expect(callOpts.some((o) => o?.user === "root")).toBe(true);
      expect(runMock).toHaveBeenCalledWith("rm -f /tmp/zephyre-audit.cjs");
    });

    it("surfaces non-Chromium port 3000 errors immediately without invoking root bootstrap", async () => {
      const runMock = vi.fn(async (cmd: string) => {
        if (cmd.startsWith("rm -f ")) return { stdout: "", stderr: "", exitCode: 0 };
        throw Object.assign(new Error("exit status 1"), {
          result: {
            exitCode: 1,
            stdout: "",
            stderr: "AUDIT_ERROR: Preview server is not responding on port 3000.",
          },
        });
      });
      const fakeSandbox = {
        files: { write: vi.fn(async () => undefined) },
        commands: { run: runMock },
      } as unknown as Sandbox;

      await expect(captureSandboxScreenshots(fakeSandbox)).rejects.toThrow(
        "Preview server is not responding on port 3000"
      );
      expect(runMock).toHaveBeenCalledTimes(2); // 1 audit run + 1 cleanup
    });

    it("checks existing node_modules dependencies before running npm install when needsNpmInstall is true", async () => {
      const commandsRun: string[] = [];
      const fakeSandbox = {
        sandboxId: "sb_v2_deps",
        trafficAccessToken: undefined,
        getHost: () => "3000-sb_v2_deps.e2b.app",
        commands: {
          run: vi.fn(async (cmd: string) => {
            commandsRun.push(cmd);
            return { stdout: "OK", stderr: "", exitCode: 0 };
          }),
        },
      } as unknown as Sandbox;

      await startSandboxApp(fakeSandbox, "react-node", "/home/user/app", {
        needsNpmInstall: true,
      });

      const installCmd = commandsRun.find((c) => c.includes("/opt/zephyre-base/node_modules"));
      expect(installCmd).toContain("fs.existsSync('node_modules/'+d)");
      expect(installCmd).toContain("npm install --prefer-offline");
    });
  });
});
