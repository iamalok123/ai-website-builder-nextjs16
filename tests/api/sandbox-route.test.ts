import { describe, it, expect, vi, beforeEach } from "vitest";
import { NextRequest } from "next/server";

const mockAuth = vi.fn();
const mockVerifySandboxOwnership = vi.fn();
const mockCreateE2bSandbox = vi.fn();
const mockConnectE2bSandbox = vi.fn();
const mockPauseE2bSandbox = vi.fn();
const mockKillE2bSandbox = vi.fn();
const mockWriteFilesToSandbox = vi.fn();
const mockStartSandboxApp = vi.fn();
const mockDeleteSandboxFiles = vi.fn();
const mockReadSandboxBackendError = vi.fn();

const mockWorkspaceFindFirst = vi.fn();
const mockWorkspaceUpdate = vi.fn();
const mockWorkspaceUpdateMany = vi.fn();

vi.mock("@/lib/auth/viewer", () => {
  const getIdentity = async () => {
    const { userId } = await mockAuth();
    return userId ? { userId: "db_user_1", legacyClerkId: userId } : null;
  };
  const getViewer = async () => {
    const identity = await getIdentity();
    return identity && { ...identity, plan: "free", credits: 100, purchasedCredits: 0 };
  };
  return {
    getIdentity,
    getViewer,
    requireViewer: async (returnTo: string) => {
      const viewer = await getViewer();
      if (!viewer) throw new Error(`NEXT_REDIRECT:/sign-in?next=${encodeURIComponent(returnTo)}`);
      return viewer;
    },
    unauthorized: () => Response.json({ message: "Please sign in" }, { status: 401 }),
  };
});

vi.mock("@/lib/e2b", () => ({
  verifySandboxOwnership: (...args: unknown[]) => mockVerifySandboxOwnership(...args),
  createE2bSandbox: (...args: unknown[]) => mockCreateE2bSandbox(...args),
  connectE2bSandbox: (...args: unknown[]) => mockConnectE2bSandbox(...args),
  pauseE2bSandbox: (...args: unknown[]) => mockPauseE2bSandbox(...args),
  killE2bSandbox: (...args: unknown[]) => mockKillE2bSandbox(...args),
  writeFilesToSandbox: (...args: unknown[]) => mockWriteFilesToSandbox(...args),
  startSandboxApp: (...args: unknown[]) => mockStartSandboxApp(...args),
  deleteSandboxFiles: (...args: unknown[]) => mockDeleteSandboxFiles(...args),
  readSandboxBackendError: (...args: unknown[]) => mockReadSandboxBackendError(...args),
  prewarmSandboxBase: vi.fn().mockResolvedValue(undefined),
  E2B_SANDBOX_TIMEOUT_MS: 300_000,
  STANDARD_VITE_CONFIG: "export default {}",
  normalizeClientApiUrls: (code: string) => code,
  prepareBackendServerFiles: (code: string) => ({ isCjs: false, files: { "server.js": code } }),
  buildBackendSupervisorCommand: () => "",
  buildViteSupervisorCommand: () => "",
  buildPythonSupervisorCommand: () => "",
}));

vi.mock("@/lib/prisma", () => ({
  db: {
    workspace: {
      findFirst: (...args: unknown[]) => mockWorkspaceFindFirst(...args),
      update: (...args: unknown[]) => mockWorkspaceUpdate(...args),
      updateMany: (...args: unknown[]) => mockWorkspaceUpdateMany(...args),
    },
  },
}));

describe("Real /api/sandbox & /api/sandbox/proxy Handlers", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mockAuth.mockResolvedValue({ userId: "clerk_user_1" });
    mockVerifySandboxOwnership.mockResolvedValue("authorized");
    mockWorkspaceUpdateMany.mockResolvedValue({ count: 1 });
  });

  it("rejects unauthenticated requests with 401", async () => {
    const { POST } = await import("@/app/api/sandbox/route");
    mockAuth.mockResolvedValueOnce({ userId: null });

    const res = await POST(
      new NextRequest("http://localhost/api/sandbox", {
        method: "POST",
        body: JSON.stringify({ action: "start" }),
        headers: { "Content-Type": "application/json" },
      })
    );
    expect(res.status).toBe(401);
  });

  it("rejects start action without files (400) and starts container when files are valid", async () => {
    const { POST } = await import("@/app/api/sandbox/route");

    const missingFilesRes = await POST(
      new NextRequest("http://localhost/api/sandbox", {
        method: "POST",
        body: JSON.stringify({ action: "start", fileData: { files: {} } }),
        headers: { "Content-Type": "application/json" },
      })
    );
    expect(missingFilesRes.status).toBe(400);

    mockCreateE2bSandbox.mockResolvedValueOnce({ sandboxId: "sb_live_1" });
    mockWriteFilesToSandbox.mockResolvedValueOnce({ stack: "react-node" });
    mockStartSandboxApp.mockResolvedValueOnce({
      previewUrl: "https://3000-sb_live_1.e2b.app",
      isPublic: true,
    });

    const startRes = await POST(
      new NextRequest("http://localhost/api/sandbox", {
        method: "POST",
        body: JSON.stringify({
          action: "start",
          fileData: { files: { "/src/App.jsx": { code: "export default function App() {}" } } },
        }),
        headers: { "Content-Type": "application/json" },
      })
    );
    expect(startRes.status).toBe(200);
    const json = await startRes.json();
    expect(json.sandboxId).toBe("sb_live_1");
    expect(json.previewUrl).toBe("https://3000-sb_live_1.e2b.app");
  });

  it("requires sandboxId for sync, pause, stop, and rejects unsupported actions", async () => {
    const { POST } = await import("@/app/api/sandbox/route");

    for (const action of ["sync", "pause", "stop"] as const) {
      const res = await POST(
        new NextRequest("http://localhost/api/sandbox", {
          method: "POST",
          body: JSON.stringify({ action }),
          headers: { "Content-Type": "application/json" },
        })
      );
      expect(res.status).toBe(400);
    }

    const badActionRes = await POST(
      new NextRequest("http://localhost/api/sandbox", {
        method: "POST",
        body: JSON.stringify({ action: "restart" }),
        headers: { "Content-Type": "application/json" },
      })
    );
    expect(badActionRes.status).toBe(400);
  });

  it("pauses and stops owned sandboxes cleanly and clears workspace.sandboxId on stop", async () => {
    const { POST } = await import("@/app/api/sandbox/route");

    mockPauseE2bSandbox.mockResolvedValueOnce(true);
    const pauseRes = await POST(
      new NextRequest("http://localhost/api/sandbox", {
        method: "POST",
        body: JSON.stringify({ action: "pause", sandboxId: "sb_pause_1" }),
        headers: { "Content-Type": "application/json" },
      })
    );
    expect(pauseRes.status).toBe(200);
    expect(await pauseRes.json()).toEqual({ success: true, paused: true });
    expect(mockPauseE2bSandbox).toHaveBeenCalledWith("sb_pause_1");

    mockKillE2bSandbox.mockResolvedValueOnce(true);
    const stopRes = await POST(
      new NextRequest("http://localhost/api/sandbox", {
        method: "POST",
        body: JSON.stringify({
          action: "stop",
          sandboxId: "sb_pause_1",
          workspaceId: "ws_owned_1",
        }),
        headers: { "Content-Type": "application/json" },
      })
    );
    expect(stopRes.status).toBe(200);
    expect(mockKillE2bSandbox).toHaveBeenCalledWith("sb_pause_1");
    expect(mockWorkspaceUpdateMany).toHaveBeenCalledWith({
      where: { id: "ws_owned_1", sandboxId: "sb_pause_1", userId: "db_user_1" },
      data: { sandboxId: null },
    });
  });

  it("validates query proxy missing/malformed/non-E2B URLs against real /api/sandbox/proxy GET handler", async () => {
    const { GET } = await import("@/app/api/sandbox/proxy/route");

    const missingRes = await GET(new NextRequest("http://localhost/api/sandbox/proxy"));
    expect(missingRes.status).toBe(400);

    const malformedRes = await GET(
      new NextRequest("http://localhost/api/sandbox/proxy?url=not-a-url")
    );
    expect(malformedRes.status).toBe(400);

    const ssrfRes = await GET(
      new NextRequest("http://localhost/api/sandbox/proxy?url=https%3A%2F%2Fmalicious-site.com%2Fsteal")
    );
    expect(ssrfRes.status).toBe(403);
  });

  it("supports speculative warm action and reuses warmSandboxId on start without recreating a sandbox", async () => {
    const { POST } = await import("@/app/api/sandbox/route");

    mockCreateE2bSandbox.mockResolvedValueOnce({ sandboxId: "sb_warm_99" });
    mockWorkspaceFindFirst.mockResolvedValueOnce({ id: "ws_1", sandboxId: null });
    mockWorkspaceUpdate.mockResolvedValueOnce({ id: "ws_1", sandboxId: "sb_warm_99" });

    const warmRes = await POST(
      new NextRequest("http://localhost/api/sandbox", {
        method: "POST",
        body: JSON.stringify({ action: "warm", workspaceId: "ws_1" }),
        headers: { "Content-Type": "application/json" },
      })
    );
    expect(warmRes.status).toBe(200);
    expect(await warmRes.json()).toEqual({
      success: true,
      sandboxId: "sb_warm_99",
      warmed: true,
    });

    mockVerifySandboxOwnership.mockResolvedValueOnce("authorized");
    mockConnectE2bSandbox.mockResolvedValueOnce({
      sandboxId: "sb_warm_99",
      setTimeout: vi.fn().mockResolvedValue(undefined),
    });
    mockWriteFilesToSandbox.mockResolvedValueOnce({ stack: "react-node", needsNpmInstall: false });
    mockStartSandboxApp.mockResolvedValueOnce({
      previewUrl: "https://3000-sb_warm_99.e2b.app",
      isPublic: true,
    });
    mockWorkspaceFindFirst.mockResolvedValueOnce({ id: "ws_1", sandboxId: "sb_warm_99" });

    const startFromWarmRes = await POST(
      new NextRequest("http://localhost/api/sandbox", {
        method: "POST",
        body: JSON.stringify({
          action: "start",
          workspaceId: "ws_1",
          warmSandboxId: "sb_warm_99",
          fileData: { files: { "/src/App.jsx": { code: "export default function App() {}" } } },
        }),
        headers: { "Content-Type": "application/json" },
      })
    );

    expect(startFromWarmRes.status).toBe(200);
    expect(mockKillE2bSandbox).not.toHaveBeenCalled();
    expect(mockCreateE2bSandbox).toHaveBeenCalledTimes(1);
    expect(mockConnectE2bSandbox).toHaveBeenCalledWith("sb_warm_99");
  });

  it("awaits synchronous dependency install when /package.json changes during sync", async () => {
    const { POST } = await import("@/app/api/sandbox/route");
    const commandsRun = vi.fn().mockResolvedValue({ stdout: "", stderr: "", exitCode: 0 });
    mockConnectE2bSandbox.mockResolvedValueOnce({
      sandboxId: "sb_sync_pkg",
      setTimeout: vi.fn().mockResolvedValue(undefined),
      files: { write: vi.fn().mockResolvedValue(undefined) },
      commands: { run: commandsRun },
    });
    mockWriteFilesToSandbox.mockResolvedValueOnce({ stack: "react-node", needsNpmInstall: true });

    const syncRes = await POST(
      new NextRequest("http://localhost/api/sandbox", {
        method: "POST",
        body: JSON.stringify({
          action: "sync",
          sandboxId: "sb_sync_pkg",
          changedFiles: {
            "/package.json": { code: '{"dependencies":{"react":"^19.0.0","recharts":"^2.15.0"}}' },
          },
        }),
        headers: { "Content-Type": "application/json" },
      })
    );

    expect(syncRes.status).toBe(200);
    expect(commandsRun).toHaveBeenCalledWith(
      expect.stringContaining("fs.existsSync('node_modules/'+d)"),
      expect.objectContaining({ timeoutMs: 65_000 })
    );
  });
});
