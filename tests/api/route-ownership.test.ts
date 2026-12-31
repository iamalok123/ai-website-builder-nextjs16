import { afterEach, describe, it, expect, vi, beforeEach } from "vitest";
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
const mockCaptureSandboxScreenshots = vi.fn();
const mockUserFindUnique = vi.fn();
const mockReserve = vi.fn();
const mockCapture = vi.fn();
const mockRelease = vi.fn();
const mockWorkspaceFindUnique = vi.fn();
const mockWorkspaceFindFirst = vi.fn();
const mockWorkspaceUpdate = vi.fn();
const mockWorkspaceUpdateMany = vi.fn();
const mockWorkspaceCreate = vi.fn();
const mockTransaction = vi.fn(async (ops: unknown): Promise<unknown> => {
  if (typeof ops === "function") {
    // Interactive transaction: run the callback against the same mocked client.
    const { db } = await import("@/lib/prisma");
    return (ops as (tx: unknown) => Promise<unknown>)(db);
  }
  return Promise.all(ops as Array<Promise<unknown>>);
});
const mockStreamGemini = vi.fn();
const mockGenerateGemini = vi.fn();
const mockRunImproveAgent = vi.fn();
const mockInteractionsCreate = vi.fn();
const mockInteractionsGet = vi.fn();
const mockInteractionsCancel = vi.fn();

const mockAjProtect = vi.fn();

vi.mock("@/lib/auth/viewer", () => {
  const getIdentity = async () => {
    const { userId } = await mockAuth();
    return userId ? { userId: "db_user_a" } : null;
  };
  const getViewer = async () => {
    const identity = await getIdentity();
    const row = identity && (await mockUserFindUnique());
    return row ? { ...identity, userId: row.id, plan: row.plan, credits: row.credits, purchasedCredits: 0 } : null;
  };
  return {
    getIdentity,
    getViewer,
    unauthorized: () => Response.json({ message: "Please sign in" }, { status: 401 }),
  };
});

// The credit engine has its own tests against a real database (tests/integration).
vi.mock("@/lib/credits/reservations", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@/lib/credits/reservations")>()),
  reserveCredits: (...args: unknown[]) => mockReserve(...args),
  captureReservation: (...args: unknown[]) => mockCapture(...args),
  releaseReservation: (...args: unknown[]) => mockRelease(...args),
  attachReservationToWorkspace: vi.fn(),
}));

// So do versions (tests/integration/workspace.test.ts).
vi.mock("@/lib/project-versions", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@/lib/project-versions")>()),
  claimProject: async () => true,
  holdForSaving: async () => "open",
  storeVersion: async () => [],
}));

vi.mock("@/lib/credits/usage", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@/lib/credits/usage")>()),
  claimDailyRun: async () => ({ ok: true, giveBack: async () => {} }),
}));

vi.mock("@google/genai", async (importOriginal) => {
  const actual = await importOriginal<typeof import("@google/genai")>();
  return {
    ...actual,
    GoogleGenAI: function MockGoogleGenAI() {
      return {
        models: {},
        chats: {},
        interactions: {
          create: (...args: unknown[]) => mockInteractionsCreate(...args),
          get: (...args: unknown[]) => mockInteractionsGet(...args),
          cancel: (...args: unknown[]) => mockInteractionsCancel(...args),
        },
      };
    },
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
  captureSandboxScreenshots: (...args: unknown[]) => mockCaptureSandboxScreenshots(...args),
  prewarmSandboxBase: vi.fn(),
  pauseExtraSandboxes: vi.fn(),
  E2B_SANDBOX_TIMEOUT_MS: 300_000,
  STANDARD_VITE_CONFIG: "export default {}",
  normalizeClientApiUrls: (c: string) => c,
  prepareBackendServerFiles: (c: string) => ({ isCjs: false, files: { "server.js": c } }),
  buildBackendSupervisorCommand: () => "",
  buildViteSupervisorCommand: () => "",
  buildPythonSupervisorCommand: () => "",
}));

vi.mock("@/lib/prisma", () => ({
  db: {
    $transaction: (...args: unknown[]) => mockTransaction(args[0]),
    user: {
      findUnique: (...args: unknown[]) => mockUserFindUnique(...args),
    },
    workspace: {
      findUnique: (...args: unknown[]) => mockWorkspaceFindUnique(...args),
      findFirst: (...args: unknown[]) => mockWorkspaceFindFirst(...args),
      update: (...args: unknown[]) => mockWorkspaceUpdate(...args),
      updateMany: (...args: unknown[]) => mockWorkspaceUpdateMany(...args),
      create: (...args: unknown[]) => mockWorkspaceCreate(...args),
    },
  },
}));

vi.mock("@/lib/arcjet", async (importOriginal) => {
  const actual = await importOriginal<typeof import("@/lib/arcjet")>();
  return {
    ...actual,
    aj: { protect: (...args: unknown[]) => mockAjProtect(...args) },
    warnIfArcjetUnconfigured: vi.fn(),
  };
});

vi.mock("@/lib/gemini-client", () => ({
  DEFAULT_GEMINI_MODEL: "gemini-4-hydrogen",
  DEFAULT_IMPROVE_GEMINI_MODEL: "gemini-4-hydrogen",
  DEFAULT_ARCHITECT_GEMINI_MODEL: "gemini-3.5-flash-lite",
  streamGeminiWithFallback: (...args: unknown[]) => mockStreamGemini(...args),
  generateGeminiContentWithFallback: (...args: unknown[]) => mockGenerateGemini(...args),
  runGeminiImproveAgent: (...args: unknown[]) => mockRunImproveAgent(...args),
  getImproveCandidateModels: () => ["gemini-4-hydrogen"],
  classifyGeminiError: () => ({ kind: "fatal", isRetryable: false, message: "err" }),
  formatUserFacingGeminiError: () => "err",
}));

describe("Route Ownership, Proxy Methods & Workspace Validation", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mockAjProtect.mockResolvedValue({ isDenied: () => false });
    mockUserFindUnique.mockResolvedValue({ id: "db_user_a", credits: 50, plan: "free" });
    mockReserve.mockResolvedValue({
      ok: true,
      reservation: { id: "res_1", cost: 10 },
      account: { id: "db_user_a", plan: "free", credits: 40, purchased: 0 },
    });
    mockCapture.mockResolvedValue(true);
    mockRelease.mockResolvedValue(true);
    mockWorkspaceUpdateMany.mockResolvedValue({ count: 1 });
    mockDeleteSandboxFiles.mockResolvedValue(1);
    mockReadSandboxBackendError.mockResolvedValue(null);
  });

  it("blocks cross-user sandbox access with 403 and sets HttpOnly proxy cookie without leaking token in JSON", async () => {
    const { POST } = await import("@/app/api/sandbox/route");

    mockAuth.mockResolvedValue({ userId: "auth_user_a" });
    mockVerifySandboxOwnership.mockResolvedValue("forbidden");

    const forbiddenReq = new NextRequest("http://localhost/api/sandbox", {
      method: "POST",
      body: JSON.stringify({ action: "sync", sandboxId: "sb-user-b", changedFiles: { "/src/App.jsx": { code: "" } } }),
      headers: { "Content-Type": "application/json" },
    });

    const forbiddenRes = await POST(forbiddenReq);
    expect(forbiddenRes.status).toBe(403);
    expect(mockConnectE2bSandbox).not.toHaveBeenCalled();

    // The person's own project still points at a preview with an old owner label:
    // it is reported as expired, so a fresh one starts, and the old one is never opened.
    mockWorkspaceFindFirst.mockResolvedValueOnce({ id: "ws_own" });
    const oldLabel = await POST(new NextRequest(forbiddenReq.url, {
      method: "POST",
      body: JSON.stringify({ action: "sync", sandboxId: "sb-old", changedFiles: { "/src/App.jsx": { code: "" } } }),
      headers: { "Content-Type": "application/json" },
    }));
    expect(oldLabel.status).toBe(404);
    expect((await oldLabel.json()).code).toBe("SANDBOX_EXPIRED");
    expect(mockWorkspaceFindFirst).toHaveBeenLastCalledWith(
      expect.objectContaining({ where: { userId: "db_user_a", sandboxId: "sb-old" } })
    );
    expect(mockConnectE2bSandbox).not.toHaveBeenCalled();

    mockCreateE2bSandbox.mockResolvedValue({ sandboxId: "sb-owned-1" });
    mockWriteFilesToSandbox.mockResolvedValue({ stack: "react-node" });
    mockStartSandboxApp.mockResolvedValue({
      previewUrl: "https://3000-sb-owned-1.e2b.app",
      trafficAccessToken: "secret-e2b-token",
      isPublic: false,
    });

    const startReq = new NextRequest("http://localhost/api/sandbox", {
      method: "POST",
      body: JSON.stringify({
        action: "start",
        fileData: { files: { "/src/App.jsx": { code: "export default function App() {}" } } },
      }),
      headers: { "Content-Type": "application/json" },
    });

    const startRes = await POST(startReq);
    expect(startRes.status).toBe(200);
    const json = await startRes.json();
    expect(json.trafficAccessToken).toBeUndefined();
    expect(startRes.headers.get("set-cookie")).toContain("zephyre_e2b_sb-owned-1=secret-e2b-token");
    expect(startRes.headers.get("set-cookie")).toContain("HttpOnly");
  });

  it("supports POST in /api/sandbox/proxy, reads HttpOnly cookie token, and blocks external 3xx SSRF redirects", async () => {
    const { POST } = await import("@/app/api/sandbox/proxy/route");
    mockAuth.mockResolvedValue({ userId: "auth_user_a" });
    mockVerifySandboxOwnership.mockResolvedValue("authorized");

    const fetchSpy = vi
      .spyOn(globalThis, "fetch")
      .mockResolvedValueOnce(new Response(JSON.stringify({ ok: true }), { status: 200 }))
      .mockResolvedValueOnce(
        new Response(null, {
          status: 302,
          headers: { location: "http://169.254.169.254/latest/meta-data" },
        })
      );

    try {
      const proxyPostReq = new NextRequest(
        "http://localhost/api/sandbox/proxy?url=https%3A%2F%2F3000-sb123.e2b.app%2Fapi%2Fitems",
        {
          method: "POST",
          body: JSON.stringify({ name: "Widget" }),
          headers: {
            "Content-Type": "application/json",
            cookie: "zephyre_e2b_sb123=cookie-secret-tok",
          },
        }
      );

      const postRes = await POST(proxyPostReq);
      expect(postRes.status).toBe(200);
      const sentInit = fetchSpy.mock.calls[0]?.[1] as RequestInit;
      const sentHeaders = sentInit.headers as Headers;
      expect(sentInit.method).toBe("POST");
      expect(sentHeaders.get("e2b-traffic-access-token")).toBe("cookie-secret-tok");

      const ssrfRedirectReq = new NextRequest(
        "http://localhost/api/sandbox/proxy?url=https%3A%2F%2F3000-sb123.e2b.app%2Fredir",
        { method: "POST" }
      );
      const redirRes = await POST(ssrfRedirectReq);
      expect(redirRes.status).toBe(403);
    } finally {
      fetchSpy.mockRestore();
    }
  });

  it("verifies workspaceId ownership before calling Gemini or Cline SDK in /api/gen-ai-code and /api/improve", async () => {
    const { POST: genPost } = await import("@/app/api/gen-ai-code/route");
    const { POST: improvePost } = await import("@/app/api/improve/route");

    mockAuth.mockResolvedValue({ userId: "auth_user_a" });
    mockUserFindUnique.mockResolvedValue({ id: "db_user_a", credits: 10, plan: "pro" });
    mockWorkspaceFindUnique.mockResolvedValue(null);

    const genReq = new NextRequest("http://localhost/api/gen-ai-code", {
      method: "POST",
      body: JSON.stringify({
        workspaceId: "ws_other_user",
        userId: "db_user_a",
        messages: [{ role: "user", content: "Build an app" }],
        fileData: null,
      }),
      headers: { "Content-Type": "application/json" },
    });

    const genRes = await genPost(genReq);
    expect(genRes.status).toBe(404);
    expect(mockStreamGemini).not.toHaveBeenCalled();

    const improveReq = new NextRequest("http://localhost/api/improve", {
      method: "POST",
      body: JSON.stringify({
        workspaceId: "ws_other_user",
        userId: "db_user_a",
        userRequest: "Add dark mode",
        fileData: { files: { "/src/App.jsx": { code: "export default function App() {}" } }, dependencies: {} },
      }),
      headers: { "Content-Type": "application/json" },
    });

    const improveRes = await improvePost(improveReq);
    expect(improveRes.status).toBe(404);
  });

  it("rejects malformed fileData payloads in updateWorkspaceFileData via Zod schema", async () => {
    const { updateWorkspaceFileData } = await import("@/actions/workspace");

    mockAuth.mockResolvedValue({ userId: "auth_user_a" });
    mockUserFindUnique.mockResolvedValue({ id: "db_user_a" });

    await updateWorkspaceFileData(
      "ws_1",
      "db_user_a",
      { files: "corrupted" } as never
    );

    expect(mockWorkspaceUpdate).not.toHaveBeenCalled();
  });

  it("gates /api/improve and image prompts by plan before any AI call or charge", async () => {
    const { POST: improvePost } = await import("@/app/api/improve/route");
    const { POST: genPost } = await import("@/app/api/gen-ai-code/route");
    mockAuth.mockResolvedValue({ userId: "auth_user_a" });
    const send = (post: typeof genPost, url: string, body: object) =>
      post(new NextRequest(`http://localhost${url}`, { method: "POST", body: JSON.stringify(body), headers: { "Content-Type": "application/json" } }));
    const improve = { workspaceId: "ws_1", userRequest: "Add dark mode" };
    const image = { name: "a.png", type: "image/png", size: 10, base64: "AAAA" };
    const withImage = { workspaceId: null, messages: [{ role: "user", content: "Build", attachedFiles: [image] }] };

    for (const plan of ["free", "standard"]) {
      mockUserFindUnique.mockResolvedValue({ id: "db_user_a", credits: 100, plan });
      const res = await send(improvePost, "/api/improve", improve);
      expect(res.status).toBe(403);
      expect(await res.json()).toMatchObject({ code: "UPGRADE_REQUIRED", requiredPlan: "pro" });
    }
    mockUserFindUnique.mockResolvedValue({ id: "db_user_a", credits: 100, plan: "free" });
    const blocked = await send(genPost, "/api/gen-ai-code", withImage);
    expect(blocked.status).toBe(403);
    expect(await blocked.json()).toMatchObject({ feature: "image_uploads", requiredPlan: "standard" });
    expect(mockReserve).not.toHaveBeenCalled();
    expect(mockStreamGemini).not.toHaveBeenCalled();
  });

  it("persists improve chat history and filters invalid newly added npm packages in /api/improve", async () => {
    const { POST: improvePost } = await import("@/app/api/improve/route");
    const { clearNpmValidationCache } = await import("@/lib/npm-validator");
    clearNpmValidationCache();

    mockAuth.mockResolvedValue({
      userId: "auth_user_a",
      has: ({ plan }: { plan: string }) => plan === "pro",
    });
    mockUserFindUnique
      .mockResolvedValueOnce({ id: "db_user_a", credits: 25, plan: "pro" })
;
    mockWorkspaceFindUnique.mockResolvedValue({
      id: "ws_1",
      version: 1,
      messages: [{ role: "user", content: "Create dashboard" }],
      fileData: {
        title: "Analytics App",
        dependencies: { react: "^19.0.0" },
        files: {
          "/src/App.jsx": { code: "export default function App() { return <main>Hi</main>; }" },
          "/src/main.jsx": { code: "import App from './App.jsx';" },
          "/index.html": { code: '<!DOCTYPE html><html><head><script id="zephyre-error-bridge"></script></head><body><div id="root"></div></body></html>' },
          "/vite.config.js": { code: "export default { server: { allowedHosts: true, watch: { usePolling: true } } };" },
          "/src/lib/utils.js": { code: "export const cn = (...a) => a.join(' ');" },
          "/README.md": { code: "# Analytics" },
          "/package.json": {
            code: JSON.stringify({
              name: "zephyre-app",
              type: "module",
              scripts: { dev: "vite --host 0.0.0.0 --port 3000" },
              dependencies: { react: "^19.0.0" },
            }),
          },
        },
      },
    });
    mockWorkspaceUpdate.mockResolvedValue({ id: "ws_1" });

    mockRunImproveAgent.mockImplementationOnce(
      async (opts: {
        onFilePatch: (path: string, code: string, reason: string) => void;
      }) => {
        const nextPkg = JSON.stringify(
          {
            name: "zephyre-app",
            type: "module",
            scripts: { dev: "vite --host 0.0.0.0 --port 3000" },
            dependencies: {
              react: "^19.0.0",
              recharts: "^2.15.0",
              "fake-hallucinated-zephyre-pkg-xyz": "^1.0.0",
            },
          },
          null,
          2
        );
        opts.onFilePatch("/package.json", nextPkg, "Install charting dependency");
        return {
          summary: "Added Recharts for analytics charts.",
          updatedFiles: { "/package.json": { code: nextPkg } },
          modelUsed: "gemini-3.5-flash",
        };
      }
    );

    const fetchSpy = vi
      .spyOn(globalThis, "fetch")
      .mockImplementation(async (input) => {
        const url = String(input);
        if (url.includes("/recharts/latest")) {
          return new Response(JSON.stringify({ name: "recharts" }), { status: 200 });
        }
        return new Response("Not Found", { status: 404 });
      });

    try {
      const req = new NextRequest("http://localhost/api/improve", {
        method: "POST",
        body: JSON.stringify({
          workspaceId: "ws_1",
          userId: "db_user_a",
          userRequest: "Add revenue chart",
          fileData: {
            title: "Analytics App",
            dependencies: { react: "^19.0.0" },
            files: {
              "/src/App.jsx": { code: "export default function App() { return <main>Hi</main>; }" },
              "/src/main.jsx": { code: "import App from './App.jsx';" },
              "/index.html": { code: '<!DOCTYPE html><html><head><script id="zephyre-error-bridge"></script></head><body><div id="root"></div></body></html>' },
              "/vite.config.js": { code: "export default { server: { allowedHosts: true, watch: { usePolling: true } } };" },
              "/src/lib/utils.js": { code: "export const cn = (...a) => a.join(' ');" },
              "/README.md": { code: "# Analytics" },
              "/package.json": {
                code: JSON.stringify({
                  name: "zephyre-app",
                  type: "module",
                  scripts: { dev: "vite --host 0.0.0.0 --port 3000" },
                  dependencies: { react: "^19.0.0" },
                }),
              },
            },
          },
        }),
        headers: { "Content-Type": "application/json" },
      });

      const res = await improvePost(req);
      expect(res.status).toBe(200);
      const sseBody = await res.text();
      expect(sseBody).toContain('"type":"done"');

      const commitCalls = mockWorkspaceUpdate.mock.calls.filter(
        (call) => Boolean((call[0] as { data?: { messages?: unknown } })?.data?.messages)
      );
      expect(commitCalls).toHaveLength(1);
      const updateCall = commitCalls[0][0] as {
        data: {
          messages: Array<{ role: string; content: string }>;
          fileData: {
            dependencies: Record<string, string>;
            files: Record<string, { code: string }>;
          };
        };
      };

      expect(updateCall.data.messages).toEqual([
        { role: "user", content: "Create dashboard" },
        { role: "user", content: "Add revenue chart" },
        expect.objectContaining({
          role: "assistant",
          content: "Added Recharts for analytics charts.",
          agentProcess: expect.objectContaining({
            mode: "improve",
            modelUsed: "gemini-3.5-flash",
          }),
        }),
      ]);
      expect(updateCall.data.fileData.dependencies.recharts).toBe("^2.15.0");
      expect(
        updateCall.data.fileData.dependencies["fake-hallucinated-zephyre-pkg-xyz"]
      ).toBeUndefined();

      const savedPkg = JSON.parse(updateCall.data.fileData.files["/package.json"].code);
      expect(savedPkg.dependencies.recharts).toBe("^2.15.0");
      expect(savedPkg.dependencies["fake-hallucinated-zephyre-pkg-xyz"]).toBeUndefined();
    } finally {
      fetchSpy.mockRestore();
    }
  });

  it("persists displayContent instead of internal Visual QA brief in /api/improve", async () => {
    const { POST: improvePost } = await import("@/app/api/improve/route");

    mockAuth.mockResolvedValue({
      userId: "auth_user_a",
      has: ({ plan }: { plan: string }) => plan === "pro",
    });
    mockUserFindUnique
      .mockResolvedValueOnce({ id: "db_user_a", credits: 15, plan: "pro" })
;
    mockWorkspaceFindUnique.mockResolvedValue({
      id: "ws_polish_1",
      version: 2,
      messages: [],
      fileData: {
        title: "Editorial App",
        dependencies: { react: "^19.0.0" },
        files: {
          "/src/App.jsx": { code: "export default function App() { return <main>Hi</main>; }" },
          "/src/main.jsx": { code: "import App from './App.jsx';" },
          "/index.html": { code: '<!DOCTYPE html><html><head><script id="zephyre-error-bridge"></script></head><body><div id="root"></div></body></html>' },
          "/vite.config.js": { code: "export default { server: { allowedHosts: true } };" },
          "/src/lib/utils.js": { code: "export const cn = (...a) => a.join(' ');" },
          "/README.md": { code: "# Editorial" },
          "/package.json": { code: JSON.stringify({ name: "app", dependencies: { react: "^19.0.0" } }) },
        },
      },
    });
    mockWorkspaceUpdate.mockResolvedValue({ id: "ws_polish_1" });
    mockRunImproveAgent.mockResolvedValueOnce({
      summary: "Fixed mobile overflow cleanly.",
      updatedFiles: {
        "/src/App.jsx": { code: "export default function App() { return <main className='overflow-x-hidden'>Hi</main>; }" },
      },
      modelUsed: "gemini-4-hydrogen",
    });

    const req = new NextRequest("http://localhost/api/improve", {
      method: "POST",
      body: JSON.stringify({
        workspaceId: "ws_polish_1",
        userId: "db_user_a",
        userRequest: "VISUAL QA POLISH BRIEF: fix 375px mobile overflow in Header",
        displayContent: "✨ Polish UI — Fix 1 layout issue",
      }),
      headers: { "Content-Type": "application/json" },
    });

    const res = await improvePost(req);
    expect(res.status).toBe(200);
    await res.text();

    const commitCall = mockWorkspaceUpdate.mock.calls.find(
      (call) => Boolean((call[0] as { data?: { messages?: unknown } })?.data?.messages)
    );
    expect(commitCall).toBeDefined();
    const updateCall = commitCall![0] as {
      data: { messages: Array<{ role: string; content: string }> };
    };
    expect(updateCall.data.messages[0]).toEqual({
      role: "user",
      content: "✨ Polish UI — Fix 1 layout issue",
    });
    expect(mockRunImproveAgent).toHaveBeenCalledWith(
      expect.objectContaining({
        initialPrompt: expect.stringContaining("VISUAL QA POLISH BRIEF: fix 375px mobile overflow in Header"),
      })
    );
  });

  it("maps Arcjet sensitive info / prompt injection to 400 and rate limit to 429 cleanly, failing open on errors", async () => {
    const { POST: genPost } = await import("@/app/api/gen-ai-code/route");
    const prevKey = process.env.ARCJET_KEY;
    process.env.ARCJET_KEY = "ajkey_test_mock";

    try {
      mockAuth.mockResolvedValue({ userId: "auth_user_a" });

      mockAjProtect.mockResolvedValueOnce({
        isErrored: () => false,
        isDenied: () => true,
        reason: {
          type: "SENSITIVE_INFO",
          isSensitiveInfo: () => true,
        },
      });
      const sensitiveRes = await genPost(
        new NextRequest("http://localhost/api/gen-ai-code", {
          method: "POST",
          body: JSON.stringify({
            workspaceId: null,
            userId: "db_user_a",
            messages: [{ role: "user", content: "Use AIzaSyExampleSecretKeyValue1234567890" }],
            fileData: null,
          }),
          headers: { "Content-Type": "application/json" },
        })
      );
      expect(sensitiveRes.status).toBe(400);
      const sensitiveBody = await sensitiveRes.json();
      expect(sensitiveBody.reason).toBe("SENSITIVE_INFO");
      expect(sensitiveBody.message).toContain("sensitive information");

      mockAjProtect.mockResolvedValueOnce({
        isErrored: () => false,
        isDenied: () => true,
        reason: {
          type: "RATE_LIMIT",
          isRateLimit: () => true,
        },
      });
      const rateRes = await genPost(
        new NextRequest("http://localhost/api/gen-ai-code", {
          method: "POST",
          body: JSON.stringify({
            workspaceId: null,
            userId: "db_user_a",
            messages: [{ role: "user", content: "Build an app" }],
            fileData: null,
          }),
          headers: { "Content-Type": "application/json" },
        })
      );
      expect(rateRes.status).toBe(429);

      // Fail open when Arcjet decision errors or rejects
      mockAjProtect.mockRejectedValueOnce(new Error("Arcjet timeout"));
      mockUserFindUnique.mockResolvedValueOnce(null);
      const errRes = await genPost(
        new NextRequest("http://localhost/api/gen-ai-code", {
          method: "POST",
          body: JSON.stringify({
            workspaceId: null,
            userId: "db_user_a",
            messages: [{ role: "user", content: "Build an app" }],
            fileData: null,
          }),
          headers: { "Content-Type": "application/json" },
        })
      );
      expect(errRes.status).toBe(401);
    } finally {
      if (prevKey === undefined) {
        delete process.env.ARCJET_KEY;
      } else {
        process.env.ARCJET_KEY = prevKey;
      }
    }
  });

  it("enforces atomic credit lock, refunds reserved credit on Stop, and loads authoritative workspace state from Postgres", async () => {
    const { POST: genPost } = await import("@/app/api/gen-ai-code/route");
    const { GET: getWorkspace } = await import("@/app/api/workspace/[id]/route");

    mockAuth.mockResolvedValue({ userId: "auth_user_a" });

    // 1. Not enough credits stops the run before any AI call
    mockUserFindUnique.mockResolvedValueOnce({ id: "db_user_a", credits: 1, plan: "free" });
    mockReserve.mockResolvedValueOnce({ ok: false, reason: "insufficient", needed: 10, available: 1 });
    const raceRes = await genPost(
      new NextRequest("http://localhost/api/gen-ai-code", {
        method: "POST",
        body: JSON.stringify({
          workspaceId: null,
          userId: "db_user_a",
          messages: [{ role: "user", content: "Build race app" }],
        }),
        headers: { "Content-Type": "application/json" },
      })
    );
    expect(raceRes.status).toBe(402);
    expect(mockStreamGemini).not.toHaveBeenCalled();

    // 2. Stop skips workspace save and refunds reserved credit, while passing externalSignal & loading server files/messages
    const { runHub } = await import("@/lib/run-hub");
    mockUserFindUnique.mockResolvedValueOnce({ id: "db_user_a", credits: 5, plan: "free" });
    mockWorkspaceFindUnique.mockResolvedValueOnce({
      id: "ws_auth_1",
      messages: [{ role: "user", content: "Create tracker" }],
      fileData: {
        title: "Tracker",
        dependencies: {},
        files: { "/src/App.jsx": { code: "export default function App() { return <main />; }" } },
      },
    });

    mockStreamGemini.mockImplementationOnce(async (opts: { externalSignal?: AbortSignal }) => {
      expect(opts.externalSignal).toBeDefined();
      void runHub.stop("db_user_a", "req-abort-1");
      expect(opts.externalSignal!.aborted).toBe(true);
      throw new Error("Request aborted");
    });

    const abortRes = await genPost(
      new NextRequest("http://localhost/api/gen-ai-code", {
        method: "POST",
        body: JSON.stringify({
          workspaceId: "ws_auth_1",
          userId: "db_user_a",
          requestId: "req-abort-1",
          message: { role: "user", content: "Add dark mode" },
        }),
        headers: { "Content-Type": "application/json" },
      })
    );
    expect(abortRes.status).toBe(200);
    await abortRes.text();
    const commitCalls = mockWorkspaceUpdate.mock.calls.filter(
      (call) => Boolean((call[0] as { data?: { fileData?: unknown; messages?: unknown } })?.data?.fileData || (call[0] as { data?: { fileData?: unknown; messages?: unknown } })?.data?.messages)
    );
    expect(commitCalls).toHaveLength(0);
    // The pending marker is cleared and refunded together, only if it is still present.
    expect(mockWorkspaceUpdateMany).toHaveBeenCalledWith({
      where: { id: "ws_auth_1", userId: "db_user_a", activeRequestId: "pending:req-abort-1" },
      data: { activeRequestId: null },
    });
    expect(mockRelease).toHaveBeenCalledWith("res_1", "stopped");
    expect(mockCapture).not.toHaveBeenCalled();

    // 3. GET /api/workspace/[id] returns saved state + activeRequestId cleanly when owned
    mockUserFindUnique.mockResolvedValueOnce({ id: "db_user_a", credits: 4, plan: "free" });
    mockWorkspaceFindFirst.mockResolvedValueOnce({
      id: "ws_auth_1",
      title: "Tracker",
      messages: [{ role: "user", content: "Create tracker" }],
      fileData: { files: {}, dependencies: {} },
      sandboxId: "sb_1",
      activeRequestId: "req-saved-1",
      user: { credits: 4, plan: "free" },
    });
    const recRes = await getWorkspace(
      new NextRequest("http://localhost/api/workspace/ws_auth_1"),
      { params: Promise.resolve({ id: "ws_auth_1" }) }
    );
    expect(recRes.status).toBe(200);
    const recJson = await recRes.json();
    expect(recJson.workspace.activeRequestId).toBe("req-saved-1");
    expect(recJson.credits).toBe(4);
  });

  describe("the automatic repair", () => {
    const REPORT = "🚨 DIAGNOSTIC ERROR REPORT\nLocation: /src/App.jsx\nCRITICAL FIX INSTRUCTIONS: fix it";
    const send = async (body: Record<string, unknown>) => {
      const { POST } = await import("@/app/api/gen-ai-code/route");
      mockAuth.mockResolvedValue({ userId: "auth_user_a" });
      mockUserFindUnique.mockResolvedValueOnce({ id: "db_user_a", credits: 5, plan: "free" });
      mockReserve.mockReset().mockResolvedValue({ ok: false, reason: "no_auto_fix" });
      mockWorkspaceFindUnique.mockResolvedValueOnce({
        id: "ws_auth_1",
        messages: [],
        fileData: { dependencies: {}, files: { "/src/App.jsx": { code: "export default 1" } } },
      });
      return POST(
        new NextRequest("http://localhost/api/gen-ai-code", {
          method: "POST",
          body: JSON.stringify(body),
          headers: { "Content-Type": "application/json" },
        })
      );
    };
    const message = { role: "user", content: REPORT };
    afterEach(() => {
      mockUserFindUnique.mockReset();
      mockWorkspaceFindUnique.mockReset();
    });

    it("asks for the free price, and says so when the build was repaired before", async () => {
      const res = await send({ workspaceId: "ws_auth_1", automatic: true, message });
      expect(mockReserve).toHaveBeenCalledWith(expect.objectContaining({ action: "auto_fix", workspaceId: "ws_auth_1" }));
      expect(res.status).toBe(409);
      expect((await res.json()).code).toBe("NO_AUTO_FIX");
    });

    it("costs the normal price when somebody asks for the fix", async () => {
      await send({ workspaceId: "ws_auth_1", message });
      expect(mockReserve).toHaveBeenCalledWith(expect.objectContaining({ action: "fix" }));
    });

    it.each([
      ["an ordinary wish", { workspaceId: "ws_auth_1", message: { role: "user", content: "Add a shop" } }],
      ["a new project", { workspaceId: null, message }],
      ["a very long text", { workspaceId: "ws_auth_1", message: { role: "user", content: REPORT + "x".repeat(20_000) } }],
      ["attached files", { workspaceId: "ws_auth_1", message: { ...message, attachedFiles: [{ name: "a.txt", type: "text/plain", size: 1, content: "Build a shop" }] } }],
      ["a picture", { workspaceId: "ws_auth_1", message: { ...message, imageUrl: "https://example.com/a.png" } }],
      ["a chat of its own", { workspaceId: "ws_auth_1", messages: [message] }],
    ])("can't be used for %s", async (_name, body) => {
      const res = await send({ ...body, automatic: true });
      expect(res.status).toBe(400);
      expect(mockReserve).not.toHaveBeenCalled();
    });
  });

  it("enforces ownership in both query and path sandbox proxies and rewrites private Vite HTML/ESM assets", async () => {
    const { GET: queryProxyGet } = await import("@/app/api/sandbox/proxy/route");
    const { GET: pathProxyGet } = await import("@/app/api/sandbox/proxy/[sandboxId]/[[...path]]/route");

    mockAuth.mockResolvedValue({ userId: "auth_attacker" });
    mockVerifySandboxOwnership.mockResolvedValue("forbidden");

    const forbiddenQueryRes = await queryProxyGet(
      new NextRequest("http://localhost/api/sandbox/proxy?url=https%3A%2F%2F3000-sb_victim.e2b.app%2F")
    );
    expect(forbiddenQueryRes.status).toBe(403);

    const forbiddenPathRes = await pathProxyGet(
      new NextRequest("http://localhost/api/sandbox/proxy/sb_victim/src/App.jsx"),
      { params: Promise.resolve({ sandboxId: "sb_victim", path: ["src", "App.jsx"] }) }
    );
    expect(forbiddenPathRes.status).toBe(403);

    mockAuth.mockResolvedValue({ userId: "auth_owner" });
    mockVerifySandboxOwnership.mockResolvedValue("authorized");

    const fetchSpy = vi
      .spyOn(globalThis, "fetch")
      .mockResolvedValueOnce(
        new Response(
          `<!doctype html><html><head></head><body><script type="module" src="/@vite/client"></script><script type="module" src="/src/main.jsx"></script></body></html>`,
          {
            status: 200,
            headers: {
              "content-type": "text/html; charset=utf-8",
              "content-length": "999",
              "content-encoding": "gzip",
            },
          }
        )
      )
      .mockResolvedValueOnce(
        new Response(
          `import App from "/src/App.jsx";\nconst routePath = "/about";\nexport default App;`,
          {
            status: 200,
            headers: { "content-type": "application/javascript" },
          }
        )
      );

    try {
      const htmlRes = await pathProxyGet(
        new NextRequest("http://localhost/api/sandbox/proxy/sb_owned1/", {
          headers: {
            cookie: "zephyre_e2b_sb_owned1=tok123; zephyre_e2b_host_sb_owned1=https://3000-sb_owned1.e2b.app",
          },
        }),
        { params: Promise.resolve({ sandboxId: "sb_owned1" }) }
      );
      expect(htmlRes.status).toBe(200);
      expect(htmlRes.headers.get("content-length")).toBeNull();
      expect(htmlRes.headers.get("content-encoding")).toBeNull();
      const htmlBody = await htmlRes.text();
      expect(htmlBody).toContain(`src="/api/sandbox/proxy/sb_owned1/@vite/client"`);
      expect(htmlBody).toContain(`src="/api/sandbox/proxy/sb_owned1/src/main.jsx"`);
      expect(htmlBody).toContain("window.fetch");

      const sentHeaders = (fetchSpy.mock.calls[0]?.[1] as RequestInit).headers as Headers;
      expect(sentHeaders.get("e2b-traffic-access-token")).toBe("tok123");

      const jsRes = await pathProxyGet(
        new NextRequest("http://localhost/api/sandbox/proxy/sb_owned1/src/main.jsx"),
        { params: Promise.resolve({ sandboxId: "sb_owned1", path: ["src", "main.jsx"] }) }
      );
      const jsBody = await jsRes.text();
      expect(jsBody).toContain(`import App from "/api/sandbox/proxy/sb_owned1/src/App.jsx"`);
      expect(jsBody).toContain(`const routePath = "/about";`);
    } finally {
      fetchSpy.mockRestore();
    }
  });

  it("persists workspace.sandboxId, removes deleted files during sync, and reports backendError on health checks", async () => {
    const { POST: sandboxPost } = await import("@/app/api/sandbox/route");

    mockAuth.mockResolvedValue({ userId: "auth_user_a" });
    mockWorkspaceFindFirst.mockResolvedValueOnce({ id: "ws_1", sandboxId: "sb_stale_old" });
    mockCreateE2bSandbox.mockResolvedValueOnce({ sandboxId: "sb_new_2" });
    mockWriteFilesToSandbox.mockResolvedValueOnce({ stack: "react-node" });
    mockStartSandboxApp.mockResolvedValueOnce({
      previewUrl: "https://3000-sb_new_2.e2b.app",
      trafficAccessToken: "priv-tok",
      isPublic: false,
    });
    mockWorkspaceUpdate.mockResolvedValueOnce({ id: "ws_1", sandboxId: "sb_new_2" });

    const startRes = await sandboxPost(
      new NextRequest("http://localhost/api/sandbox", {
        method: "POST",
        body: JSON.stringify({
          action: "start",
          workspaceId: "ws_1",
          fileData: { files: { "/src/App.jsx": { code: "export default function App() {}" } } },
        }),
        headers: { "Content-Type": "application/json" },
      })
    );
    expect(startRes.status).toBe(200);
    const startJson = await startRes.json();
    expect(startJson.proxyUrl).toBe("/api/sandbox/proxy/sb_new_2/");
    expect(mockKillE2bSandbox).toHaveBeenCalledWith("sb_stale_old");
    expect(mockWorkspaceUpdate).toHaveBeenCalledWith({
      where: { id: "ws_1" },
      data: { sandboxId: "sb_new_2" },
    });

    mockVerifySandboxOwnership.mockResolvedValue("authorized");
    const mockRun = vi.fn().mockResolvedValue({ stdout: "alive" });
    const mockWrite = vi.fn().mockResolvedValue(undefined);
    mockConnectE2bSandbox.mockResolvedValue({
      sandboxId: "sb_new_2",
      setTimeout: vi.fn().mockResolvedValue(undefined),
      getHost: () => "3000-sb_new_2.e2b.app",
      trafficAccessToken: "priv-tok",
      files: { write: mockWrite },
      commands: { run: mockRun },
    });

    const syncRes = await sandboxPost(
      new NextRequest("http://localhost/api/sandbox", {
        method: "POST",
        body: JSON.stringify({
          action: "sync",
          sandboxId: "sb_new_2",
          workspaceId: "ws_1",
          deletedPaths: ["/src/Obsolete.jsx"],
        }),
        headers: { "Content-Type": "application/json" },
      })
    );
    expect(syncRes.status).toBe(200);
    const syncJson = await syncRes.json();
    expect(syncJson.deletedCount).toBe(1);
    expect(mockDeleteSandboxFiles).toHaveBeenCalledWith(
      expect.anything(),
      ["/src/Obsolete.jsx"],
      "/home/user/app"
    );

    mockReadSandboxBackendError.mockResolvedValueOnce(
      "server.js crashed on port 3001:\nSyntaxError: Unexpected token"
    );
    const healthRes = await sandboxPost(
      new NextRequest("http://localhost/api/sandbox", {
        method: "POST",
        body: JSON.stringify({
          action: "health",
          sandboxId: "sb_new_2",
          workspaceId: "ws_1",
        }),
        headers: { "Content-Type": "application/json" },
      })
    );
    expect(healthRes.status).toBe(200);
    const healthJson = await healthRes.json();
    expect(healthJson.isPublic).toBe(false);
    expect(healthJson.proxyUrl).toBe("/api/sandbox/proxy/sb_new_2/");
    expect(healthJson.backendError).toContain("server.js crashed on port 3001");
  });

  it("emits incremental SSE file events during streaming before final done event", async () => {
    const { POST: genPost } = await import("@/app/api/gen-ai-code/route");

    mockAuth.mockResolvedValue({ userId: "auth_user_a" });
    mockUserFindUnique.mockResolvedValueOnce({ id: "db_user_a", credits: 5, plan: "free" });
    mockWorkspaceCreate.mockResolvedValue({ id: "ws_stream_1" });
    mockWorkspaceUpdate.mockResolvedValue({ id: "ws_stream_1" });

    const finalJson = JSON.stringify({
      assistantMessage: "Built cleanly",
      title: "Live Stream",
      files: {
        "/src/components/Hero.jsx": {
          code: "export default function Hero() { return <section>Hero</section>; }",
        },
        "/src/App.jsx": {
          code: "import Hero from './components/Hero';\nexport default function App() { return <main><Hero /></main>; }",
        },
      },
      dependencies: {},
    });

    mockStreamGemini.mockImplementationOnce(async (opts: { onTextChunk?: (t: string) => void }) => {
      const splitPoint = finalJson.indexOf('"/src/App.jsx"');
      opts.onTextChunk?.(finalJson.slice(0, splitPoint));
      opts.onTextChunk?.(finalJson);
      return {
        text: finalJson,
        modelUsed: "gemini-3.6-flash",
        finishReason: "STOP",
        recoveredPartial: false,
      };
    });

    const req = new NextRequest("http://localhost/api/gen-ai-code", {
      method: "POST",
      body: JSON.stringify({
        workspaceId: null,
        userId: "db_user_a",
        requestId: "req-stream-1",
        messages: [{ role: "user", content: "Build a hero landing page" }],
        fileData: null,
      }),
      headers: { "Content-Type": "application/json" },
    });

    const res = await genPost(req);
    expect(res.status).toBe(200);
    const rawSse = await res.text();
    const events = rawSse
      .split("\n\n")
      .filter((line) => line.startsWith("data: "))
      .map((line) => JSON.parse(line.slice(6)));

    const fileEvents = events.filter((e) => e.type === "file");
    expect(fileEvents).toHaveLength(2);
    expect(fileEvents[0]).toMatchObject({ path: "/src/components/Hero.jsx" });
    expect(fileEvents[1]).toMatchObject({ path: "/src/App.jsx" });
    expect(events.some((e) => e.type === "done" && e.workspaceId === "ws_stream_1")).toBe(true);
  });

  it("streams tagged-protocol files, adds the starter kit, and records the prompt version", async () => {
    const { POST: genPost } = await import("@/app/api/gen-ai-code/route");

    mockAuth.mockResolvedValue({ userId: "auth_user_a" });
    mockUserFindUnique.mockResolvedValueOnce({ id: "db_user_a", credits: 5, plan: "free" });
    mockWorkspaceCreate.mockResolvedValue({ id: "ws_tags_1" });
    mockWorkspaceUpdate.mockResolvedValue({ id: "ws_tags_1" });

    const tagged = [
      "<title>Tag Stream</title>",
      '<file path="/src/components/Hero.jsx">',
      'import { Button } from "@/components/ui/button";',
      'import { Github } from "lucide-react";',
      "export default function Hero() { return <section><Github /><Button>Go</Button></section>; }",
      "</file>",
      '<file path="/src/App.jsx">',
      'import Hero from "./components/Hero";',
      'import { Toaster } from "@/components/ui/toast";',
      "export default function App() { const [open] = useState(false); return <main data-open={open}><Hero /><Toaster /></main>; }",
      "</file>",
      "<summary>",
      "Built a hero page.",
      "</summary>",
    ].join("\n");

    mockStreamGemini.mockImplementationOnce(async (opts: { onTextChunk?: (t: string) => void; config?: { responseMimeType?: string } }) => {
      expect(opts.config?.responseMimeType).toBeUndefined();
      const splitPoint = tagged.indexOf('<file path="/src/App.jsx">');
      opts.onTextChunk?.(tagged.slice(0, splitPoint));
      opts.onTextChunk?.(tagged);
      return { text: tagged, modelUsed: "gemini-3.6-flash", finishReason: "STOP", recoveredPartial: false };
    });

    const res = await genPost(
      new NextRequest("http://localhost/api/gen-ai-code", {
        method: "POST",
        body: JSON.stringify({
          workspaceId: null,
          userId: "db_user_a",
          requestId: "req-tags-1",
          messages: [{ role: "user", content: "Build a hero landing page" }],
          fileData: null,
        }),
        headers: { "Content-Type": "application/json" },
      })
    );
    expect(res.status).toBe(200);
    const events = (await res.text())
      .split("\n\n")
      .filter((line) => line.startsWith("data: "))
      .map((line) => JSON.parse(line.slice(6)));

    const fileEvents = events.filter((e) => e.type === "file");
    expect(fileEvents.map((e) => e.path)).toEqual(["/src/components/Hero.jsx", "/src/App.jsx"]);
    const done = events.find((e) => e.type === "done");
    expect(done).toBeTruthy();
    const files = done.fileData.files as Record<string, { code: string }>;
    expect(files["/src/components/ui/button.jsx"]).toBeTruthy();
    expect(files["/server.js"].code).toContain("/api/:collection");
    expect(files["/src/components/Hero.jsx"].code).toContain("Code2 as Github");
    expect(files["/src/App.jsx"].code).toContain('import { useState } from "react";');
    expect(files["/vite.config.js"].code).toContain("alias");
    expect(done.assistantMessage).toContain("Built a hero page.");
    expect(done.agentProcess.promptVersion).toMatch(/^v2\./);
  });

  it("applies tagged follow-up edits, repairs a failed SEARCH block on the light model, and uses Lite for small edits", async () => {
    const { POST: genPost } = await import("@/app/api/gen-ai-code/route");

    mockAuth.mockResolvedValue({ userId: "auth_user_a" });
    mockUserFindUnique.mockResolvedValue({ id: "db_user_a", credits: 5, plan: "free" });
    mockWorkspaceFindUnique.mockResolvedValue({
      id: "ws_edit_1",
      version: 3,
      messages: [],
      fileData: {
        title: "Edit App",
        dependencies: {},
        files: {
          "/src/App.jsx": { code: "export default function App() {\n  return <h1 className=\"text-xl\">Hello</h1>;\n}\n" },
          "/src/components/Footer.jsx": { code: "export default function Footer() {\n  return <footer>Old footer</footer>;\n}\n" },
        },
      },
    });
    mockWorkspaceUpdate.mockResolvedValue({ id: "ws_edit_1" });

    const tagged = [
      '<edit path="/src/App.jsx">',
      "<<<<<<< SEARCH",
      '  return <h1 className="text-xl">Hello</h1>;',
      "=======",
      '  return <h1 className="text-4xl">Hello</h1>;',
      ">>>>>>> REPLACE",
      "</edit>",
      '<edit path="/src/components/Footer.jsx">',
      "<<<<<<< SEARCH",
      "  return <footer>Missing text</footer>;",
      "=======",
      "  return <footer>New footer</footer>;",
      ">>>>>>> REPLACE",
      "</edit>",
      "<summary>",
      "Made the heading bigger.",
      "</summary>",
    ].join("\n");
    mockStreamGemini.mockImplementationOnce(async () => ({
      text: tagged,
      modelUsed: "gemini-3.5-flash-lite",
      finishReason: "STOP",
      recoveredPartial: false,
    }));
    mockGenerateGemini.mockImplementationOnce(async () => ({
      text: '<file path="/src/components/Footer.jsx">\nexport default function Footer() {\n  return <footer>New footer</footer>;\n}\n</file>\n<summary>Fixed footer.</summary>',
      modelUsed: "gemini-3.5-flash-lite",
    }));

    const res = await genPost(
      new NextRequest("http://localhost/api/gen-ai-code", {
        method: "POST",
        body: JSON.stringify({
          workspaceId: "ws_edit_1",
          userId: "db_user_a",
          requestId: "req-edit-1",
          messages: [{ role: "user", content: "make the heading bigger" }],
          fileData: null,
        }),
        headers: { "Content-Type": "application/json" },
      })
    );
    expect(res.status).toBe(200);
    const events = (await res.text())
      .split("\n\n")
      .filter((line) => line.startsWith("data: "))
      .map((line) => JSON.parse(line.slice(6)));
    const errorEvent = events.find((e) => e.type === "error");
    expect(errorEvent).toBeUndefined();
    const done = events.find((e) => e.type === "done");
    expect(done).toBeTruthy();

    const streamArgs = mockStreamGemini.mock.calls[0][0] as { preferredModel: string; contents: Array<{ parts: Array<{ text?: string }> }> };
    expect(streamArgs.preferredModel).toBe("gemini-3.5-flash-lite");
    const lastText = streamArgs.contents.at(-1)!.parts.map((p) => p.text ?? "").join("");
    expect(lastText).toContain('<file path="/src/components/Footer.jsx">');
    expect(lastText).not.toContain("MANDATORY DOMAIN BLUEPRINT");

    const repairArgs = mockGenerateGemini.mock.calls[0][0] as { preferredModel: string; contents: Array<{ parts: Array<{ text: string }> }> };
    expect(repairArgs.preferredModel).toBe("gemini-3.5-flash-lite");
    expect(repairArgs.contents[0].parts[0].text).toContain("did not match");

    const files = done.fileData.files as Record<string, { code: string }>;
    expect(files["/src/App.jsx"].code).toContain("text-4xl");
    expect(files["/src/components/Footer.jsx"].code).toContain("New footer");
    // Legacy projects don't get the generic server forced on them
    expect(files["/server.js"]).toBeUndefined();
  });

  it("validates request payloads with Zod, skips historical binary image fetches to cap memory, and enables conditional search/URL tools", async () => {
    const { POST: genPost } = await import("@/app/api/gen-ai-code/route");
    mockAuth.mockResolvedValue({ userId: "auth_user_a" });

    // A message without text should fail validation with 400
    const badReqRes = await genPost(
      new NextRequest("http://localhost/api/gen-ai-code", {
        method: "POST",
        body: JSON.stringify({ messages: [{ role: "user" }] }),
        headers: { "Content-Type": "application/json" },
      })
    );
    expect(badReqRes.status).toBe(400);

    // Valid follow-up with an OLD image attachment and a NEW URL prompt
    mockUserFindUnique.mockResolvedValueOnce({ id: "db_user_a", credits: 5, plan: "free" });
    mockWorkspaceCreate.mockResolvedValueOnce({ id: "ws_mem_1", version: 1, title: "Docs Site" });

    const fetchSpy = vi
      .spyOn(globalThis, "fetch")
      .mockResolvedValue(new Response(new Uint8Array([1, 2, 3]), { status: 200 }));

    let capturedTools: unknown;
    let capturedContents: Array<{ role: string; parts: Array<{ inlineData?: unknown; text?: string }> }> = [];

    mockStreamGemini.mockImplementationOnce(async (opts: { config?: { tools?: unknown }; contents?: typeof capturedContents }) => {
      capturedTools = opts.config?.tools;
      capturedContents = opts.contents ?? [];
      return {
        text: JSON.stringify({
          assistantMessage: "Built from reference URL",
          title: "Linear Style SaaS",
          files: { "/src/App.jsx": { code: "export default function App() { return <main>SaaS</main>; }" } },
          dependencies: {},
        }),
        modelUsed: "gemini-3.6-flash",
        finishReason: "STOP",
        recoveredPartial: false,
        groundingSources: [{ title: "Linear", uri: "https://linear.app" }],
      };
    });

    const prevTavilyKey = process.env.TAVILY_API_KEY;
    process.env.TAVILY_API_KEY = "tvly-test-key";
    fetchSpy.mockImplementation(async (input) => {
      const url = String(input);
      if (url.includes("api.tavily.com/search")) {
        return new Response(
          JSON.stringify({
            query: "Redesign inspired by",
            answer: "Linear uses crisp monochrome surfaces.",
            results: [{ title: "Linear", url: "https://linear.app", content: "Clean UI" }],
          }),
          { status: 200, headers: { "Content-Type": "application/json" } }
        );
      }
      if (url.includes("api.tavily.com/extract")) {
        return new Response(
          JSON.stringify({
            results: [{ url: "https://linear.app", raw_content: "# Linear" }],
            failed_results: [],
          }),
          { status: 200, headers: { "Content-Type": "application/json" } }
        );
      }
      return new Response(null, { status: 200 });
    });

    try {
      const res = await genPost(
        new NextRequest("http://localhost/api/gen-ai-code", {
          method: "POST",
          body: JSON.stringify({
            workspaceId: null,
            userId: "db_user_a",
            useWebSearch: true,
            messages: [
              {
                role: "user",
                content: "First turn mockup",
                attachedFiles: [
                  {
                    name: "old-mockup.png",
                    type: "image/png",
                    size: 500000,
                    url: "https://cdn.example.com/old-mockup.png",
                  },
                ],
              },
              { role: "assistant", content: "Built initial version." },
              {
                role: "user",
                content: "Redesign inspired by https://linear.app and http://127.0.0.1:8080/internal",
              },
            ],
          }),
          headers: { "Content-Type": "application/json" },
        })
      );
      expect(res.status).toBe(200);
      const sseText = await res.text();
      expect(sseText).toContain("https://linear.app");

      // Old attachment URL must NOT be fetched or loaded into Node RAM as inlineData
      const fetchedUrls = fetchSpy.mock.calls.map(([u]) => String(u));
      expect(fetchedUrls).not.toContain("https://cdn.example.com/old-mockup.png");
      expect(capturedContents[0]?.parts?.every((p) => !p.inlineData)).toBe(true);

      // Tavily search & extract endpoints must be called cleanly
      expect(fetchedUrls.some((u) => u.includes("api.tavily.com/search"))).toBe(true);
      expect(fetchedUrls.some((u) => u.includes("api.tavily.com/extract"))).toBe(true);
      expect(capturedTools).toBeUndefined();
    } finally {
      fetchSpy.mockRestore();
      if (prevTavilyKey === undefined) delete process.env.TAVILY_API_KEY;
      else process.env.TAVILY_API_KEY = prevTavilyKey;
    }
  });

  it("gates /api/research to Pro users cleanly and executes Tavily search + Gemini Flash synthesis", async () => {
    const { POST: researchPost } = await import("@/app/api/research/route");

    mockAuth.mockResolvedValue({ userId: "auth_user_a", has: () => false });
    mockUserFindUnique.mockResolvedValueOnce({ id: "db_user_a", credits: 10, plan: "free" });
    const freeRes = await researchPost(
      new NextRequest("http://localhost/api/research", {
        method: "POST",
        body: JSON.stringify({ userId: "db_user_a", topic: "AI SaaS analytics benchmark" }),
        headers: { "Content-Type": "application/json" },
      })
    );
    expect(freeRes.status).toBe(403);

    const prevKey = process.env.TAVILY_API_KEY;
    delete process.env.TAVILY_API_KEY;
    mockAuth.mockResolvedValue({ userId: "auth_user_a", has: ({ plan }: { plan: string }) => plan === "pro" });
    mockUserFindUnique.mockResolvedValueOnce({ id: "db_user_a", credits: 10, plan: "pro" });
    const missingKeyRes = await researchPost(
      new NextRequest("http://localhost/api/research", {
        method: "POST",
        body: JSON.stringify({ userId: "db_user_a", topic: "AI SaaS analytics benchmark" }),
        headers: { "Content-Type": "application/json" },
      })
    );
    expect(missingKeyRes.status).toBe(503);

    process.env.TAVILY_API_KEY = "tvly-test-key";
    const fetchSpy = vi.spyOn(globalThis, "fetch").mockResolvedValueOnce(
      new Response(
        JSON.stringify({
          query: "AI SaaS analytics benchmark",
          answer: "Real-time MRR cards and cohort grids.",
          results: [
            {
              title: "ChartMogul Benchmarks",
              url: "https://chartmogul.com/benchmarks",
              content: "SaaS retention metrics.",
            },
          ],
        }),
        { status: 200, headers: { "Content-Type": "application/json" } }
      )
    );

    try {
      mockUserFindUnique.mockResolvedValueOnce({ id: "db_user_a", credits: 10, plan: "pro" });
      mockGenerateGemini.mockResolvedValueOnce({
        text: "1. Real-time MRR cards\n2. Cohort retention grid",
        modelUsed: "gemini-3.6-flash",
      });

      const proRes = await researchPost(
        new NextRequest("http://localhost/api/research", {
          method: "POST",
          body: JSON.stringify({ userId: "db_user_a", topic: "AI SaaS analytics benchmark" }),
          headers: { "Content-Type": "application/json" },
        })
      );
      expect(proRes.status).toBe(200);
      const proJson = await proRes.json();
      expect(proJson.status).toBe("completed");
      expect(proJson.mode).toBe("tavily-research");
      expect(proJson.brief).toContain("Real-time MRR cards");
      expect(proJson.sources).toEqual([
        { title: "ChartMogul Benchmarks", url: "https://chartmogul.com/benchmarks" },
      ]);
    } finally {
      fetchSpy.mockRestore();
      if (prevKey === undefined) delete process.env.TAVILY_API_KEY;
      else process.env.TAVILY_API_KEY = prevKey;
    }
  });

  it("enforces sandbox & workspace ownership on /api/sandbox screenshot and /api/visual-audit routes", async () => {
    const { POST: sandboxPost } = await import("@/app/api/sandbox/route");
    const { POST: auditPost } = await import("@/app/api/visual-audit/route");

    // 1. Unauthenticated /api/visual-audit rejected with 401
    mockAuth.mockResolvedValueOnce({ userId: null });
    const unauthRes = await auditPost(
      new NextRequest("http://localhost/api/visual-audit", {
        method: "POST",
        body: JSON.stringify({ sandboxId: "sb_1", workspaceId: "ws_1" }),
        headers: { "Content-Type": "application/json" },
      })
    );
    expect(unauthRes.status).toBe(401);

    // 2. Cross-user workspace ownership rejected with 403 on /api/visual-audit
    mockAuth.mockResolvedValueOnce({ userId: "auth_user_a" });
    mockWorkspaceFindFirst.mockResolvedValueOnce(null);
    const foreignWsRes = await auditPost(
      new NextRequest("http://localhost/api/visual-audit", {
        method: "POST",
        body: JSON.stringify({ sandboxId: "sb_other", workspaceId: "ws_other" }),
        headers: { "Content-Type": "application/json" },
      })
    );
    expect(foreignWsRes.status).toBe(403);

    // 3. Cross-user sandbox ownership rejected with 403 on /api/sandbox screenshot
    mockAuth.mockResolvedValueOnce({ userId: "auth_user_a" });
    mockVerifySandboxOwnership.mockResolvedValueOnce("forbidden");
    const foreignShotRes = await sandboxPost(
      new NextRequest("http://localhost/api/sandbox", {
        method: "POST",
        body: JSON.stringify({ action: "screenshot", sandboxId: "sb_other" }),
        headers: { "Content-Type": "application/json" },
      })
    );
    expect(foreignShotRes.status).toBe(403);

    // 4. Owned /api/visual-audit captures sandbox screenshots and returns Vision + telemetry critique
    mockAuth.mockResolvedValueOnce({ userId: "auth_user_a" });
    mockWorkspaceFindFirst.mockResolvedValueOnce({
      id: "ws_1",
      userId: "db_user_a",
      fileData: { files: { "/src/App.jsx": { code: "export default function App(){}" } } },
    });
    mockVerifySandboxOwnership.mockResolvedValueOnce("owner");
    mockConnectE2bSandbox.mockResolvedValueOnce({
      setTimeout: vi.fn().mockResolvedValue(undefined),
    });
    mockCaptureSandboxScreenshots.mockResolvedValueOnce({
      desktopBase64: "ZGVza3RvcA==",
      mobileBase64: "bW9iaWxl",
      mimeType: "image/jpeg",
      metrics: {
        desktopWidth: 1440,
        desktopScrollWidth: 1440,
        desktopOverflowPx: 0,
        mobileWidth: 375,
        mobileScrollWidth: 420,
        mobileOverflowPx: 45,
        emptyRoot: false,
        brokenImageCount: 0,
        bodyBg: "rgb(255, 255, 255)",
        bodyColor: "rgb(17, 17, 17)",
        h1FontSize: "42px",
        consoleErrors: [],
      },
    });
    mockGenerateGemini.mockResolvedValueOnce({
      text: JSON.stringify({
        clean: false,
        summary: "Mobile navigation overflows horizontally.",
        issues: ["Header links overflow 375px viewport"],
        surgicalFixPrompt: "Collapse header navigation into mobile sheet at md breakpoint.",
      }),
    });

    const auditOk = await auditPost(
      new NextRequest("http://localhost/api/visual-audit", {
        method: "POST",
        body: JSON.stringify({ sandboxId: "sb_1", workspaceId: "ws_1" }),
        headers: { "Content-Type": "application/json" },
      })
    );
    expect(auditOk.status).toBe(200);
    const auditJson = await auditOk.json();
    expect(auditJson.clean).toBe(false);
    expect(auditJson.issues.some((i: string) => i.includes("45px"))).toBe(true);
    expect(auditJson.surgicalFixPrompt).toContain("Collapse header navigation");

    // 5. Classified 422 response when sandbox preview port 3000 is not responding
    mockAuth.mockResolvedValueOnce({ userId: "auth_user_a" });
    mockWorkspaceFindFirst.mockResolvedValueOnce({
      id: "ws_1",
      userId: "db_user_a",
      fileData: { files: { "/src/App.jsx": { code: "export default function App(){}" } } },
    });
    mockVerifySandboxOwnership.mockResolvedValueOnce("owner");
    mockConnectE2bSandbox.mockResolvedValueOnce({
      setTimeout: vi.fn().mockResolvedValue(undefined),
    });
    mockCaptureSandboxScreenshots.mockRejectedValueOnce(
      new Error("AUDIT_ERROR: Preview server is not responding on port 3000.")
    );
    const previewDownRes = await auditPost(
      new NextRequest("http://localhost/api/visual-audit", {
        method: "POST",
        body: JSON.stringify({ sandboxId: "sb_1", workspaceId: "ws_1" }),
        headers: { "Content-Type": "application/json" },
      })
    );
    expect(previewDownRes.status).toBe(422);
    const previewDownJson = await previewDownRes.json();
    expect(previewDownJson.code).toBe("PREVIEW_NOT_READY");

    // 6. Classified 503 response when Chromium shared libs remain unavailable
    mockAuth.mockResolvedValueOnce({ userId: "auth_user_a" });
    mockWorkspaceFindFirst.mockResolvedValueOnce({
      id: "ws_1",
      userId: "db_user_a",
      fileData: { files: { "/src/App.jsx": { code: "export default function App(){}" } } },
    });
    mockVerifySandboxOwnership.mockResolvedValueOnce("owner");
    mockConnectE2bSandbox.mockResolvedValueOnce({
      setTimeout: vi.fn().mockResolvedValue(undefined),
    });
    mockCaptureSandboxScreenshots.mockRejectedValueOnce(
      new Error("error while loading shared libraries: libnspr4.so")
    );
    const browserMissingRes = await auditPost(
      new NextRequest("http://localhost/api/visual-audit", {
        method: "POST",
        body: JSON.stringify({ sandboxId: "sb_1", workspaceId: "ws_1" }),
        headers: { "Content-Type": "application/json" },
      })
    );
    expect(browserMissingRes.status).toBe(503);
    const browserMissingJson = await browserMissingRes.json();
    expect(browserMissingJson.code).toBe("SANDBOX_CHROMIUM_UNAVAILABLE");
  });
});
