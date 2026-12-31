import { describe, it, expect, vi, beforeEach } from "vitest";
import { ACTION_COST, classifyRun } from "@/lib/plans/catalog";
import type { FileData, Message } from "@/types/workspace";

const mockAuth = vi.fn();
const mockRevalidatePath = vi.fn();
const mockUserFindUnique = vi.fn();
const mockWorkspaceFindUnique = vi.fn();
const mockWorkspaceUpdate = vi.fn();
const mockWorkspaceUpdateMany = vi.fn();
const mockWorkspaceSnapshotCreate = vi.fn();
const mockWorkspaceSnapshotFindFirst = vi.fn();
const mockWorkspaceSnapshotFindMany = vi.fn();
const mockWorkspaceSnapshotDeleteMany = vi.fn();
const mockWorkspaceMessageCreateMany = vi.fn();

vi.mock("@/lib/auth/viewer", () => {
  const getIdentity = async () => {
    const { userId } = await mockAuth();
    return userId ? { userId: "db_owner" } : null;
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

vi.mock("next/cache", () => ({
  revalidatePath: (...args: unknown[]) => mockRevalidatePath(...args),
}));

vi.mock("@/lib/prisma", () => ({
  db: {
    user: {
      findUnique: (...args: unknown[]) => mockUserFindUnique(...args),
    },
    workspace: {
      findUnique: (...args: unknown[]) => mockWorkspaceFindUnique(...args),
      update: (...args: unknown[]) => mockWorkspaceUpdate(...args),
      updateMany: (...args: unknown[]) => mockWorkspaceUpdateMany(...args),
    },
    workspaceSnapshot: {
      create: (...args: unknown[]) => mockWorkspaceSnapshotCreate(...args),
      findFirst: (...args: unknown[]) => mockWorkspaceSnapshotFindFirst(...args),
      findMany: (...args: unknown[]) => mockWorkspaceSnapshotFindMany(...args),
      deleteMany: (...args: unknown[]) => mockWorkspaceSnapshotDeleteMany(...args),
    },
    workspaceMessage: {
      createMany: (...args: unknown[]) => mockWorkspaceMessageCreateMany(...args),
    },
  },
}));

describe("Workspace Data Schemas, Normalization & Snapshots", () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  describe("Constants", () => {
    it("prices a build from what is saved, not from what the browser claims", () => {
      expect(ACTION_COST).toEqual({ new_site: 10, polish: 5, change: 4, fix: 2 });
      expect(classifyRun({ savedFileCount: 0, isErrorReport: true })).toBe("new_site");
      expect(classifyRun({ savedFileCount: 3, isErrorReport: true })).toBe("fix");
      expect(classifyRun({ savedFileCount: 3, isErrorReport: false })).toBe("change");
    });
  });

  describe("FileData Schema Integrity", () => {
    it("should validate a complete Vite + React project structure", () => {
      const sampleFileData: FileData = {
        title: "Test Project",
        files: {
          "/index.html": { code: "<html></html>" },
          "/vite.config.js": { code: "export default {}" },
          "/package.json": { code: "{}" },
          "/src/main.jsx": { code: "console.log('main')" },
          "/src/App.jsx": { code: "export default function App() {}" },
        },
        dependencies: {
          "lucide-react": "^1.0.0",
          clsx: "^2.0.0",
        },
      };

      expect(sampleFileData.title).toBe("Test Project");
      expect(Object.keys(sampleFileData.files)).toHaveLength(5);
      expect(sampleFileData.dependencies["lucide-react"]).toBe("^1.0.0");
    });
  });

  describe("Message Schema & Normalized Persistence", () => {
    it("should accept valid assistant and user messages with optional image attachments", () => {
      const messages: Message[] = [
        {
          role: "user",
          content: "Build a landing page",
          imageUrl: "https://example.com/mockup.png",
        },
        {
          role: "assistant",
          content: "Created the landing page with Tailwind",
        },
      ];

      expect(messages[0].role).toBe("user");
      expect(messages[0].imageUrl).toBeDefined();
      expect(messages[1].role).toBe("assistant");
    });

    it("compresses and restores workspace FileData round-trip", async () => {
      const {
        compressWorkspaceFileData,
        decompressWorkspaceFileData,
        hydrateWorkspaceMessages,
      } = await import("@/lib/workspace-persistence");

      const largeCode = "export default function App() {\n" + "  return <div>Hello World</div>;\n".repeat(40) + "}";
      const fileData: FileData = {
        title: "Compressed App",
        files: { "/src/App.jsx": { code: largeCode } },
        dependencies: { react: "^19.0.0" },
      };

      const rawBytes = Buffer.byteLength(JSON.stringify(fileData), "utf8");
      const zipped = compressWorkspaceFileData(fileData);
      expect(zipped.byteLength).toBeLessThan(rawBytes);
      expect(decompressWorkspaceFileData(zipped)).toEqual(fileData);

      // Prefer normalized messageRecords when present, else legacy JSON fallback
      const normalized = hydrateWorkspaceMessages(
        [{ role: "user", content: "legacy" }],
        [{ role: "user", content: "normalized", displayContent: null, imageUrl: null, attachedFiles: null }]
      );
      expect(normalized).toEqual([{ role: "user", content: "normalized" }]);
      expect(hydrateWorkspaceMessages([{ role: "assistant", content: "fallback" }], [])).toEqual([
        { role: "assistant", content: "fallback" },
      ]);
    });

    it("enforces optimistic version locking in updateWorkspaceFileData", async () => {
      const { updateWorkspaceFileData } = await import("@/actions/workspace");

      mockAuth.mockResolvedValue({ userId: "auth_owner" });
      mockUserFindUnique.mockResolvedValue({ id: "db_owner" });

      // Simulated conflict when another tab / AI run already bumped version
      mockWorkspaceUpdateMany.mockResolvedValueOnce({ count: 0 });
      const conflictResult = await updateWorkspaceFileData(
        "ws_1",
        "db_owner",
        { files: { "/src/App.jsx": { code: "stale edit" } }, dependencies: {} },
        3
      );
      expect(conflictResult).toEqual({ saved: false, conflict: true });
    });
  });
});
