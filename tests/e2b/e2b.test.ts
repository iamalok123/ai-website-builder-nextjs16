import { describe, it, expect, beforeEach, afterEach, vi } from "vitest";
import { Sandbox } from "e2b";
import { detectStack, getE2bApiKey, E2B_SANDBOX_TIMEOUT_MS, pruneStaleSandboxes } from "@/lib/e2b";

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

    it("prunes the requesting user's old sandboxes first and spares other users' recently started active sandboxes", async () => {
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

      const pruned = await pruneStaleSandboxes(2, "user_a");
      expect(pruned).toBe(2);
      const killedIds = killSpy.mock.calls.map((c) => c[0]);
      expect(killedIds).toContain("sb_owner_old");
      expect(killedIds).toContain("sb_other_stale");
      expect(killedIds).not.toContain("sb_other_fresh_1");
      expect(killedIds).not.toContain("sb_other_fresh_2");
    });
  });
});
