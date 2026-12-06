import { describe, it, expect, vi, beforeEach } from "vitest";
import { CREDIT_COST_PER_GENERATION } from "@/lib/constants";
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

vi.mock("@clerk/nextjs/server", () => ({
  auth: () => mockAuth(),
}));

vi.mock("next/cache", () => ({
  revalidatePath: (...args: unknown[]) => mockRevalidatePath(...args),
}));

vi.mock("@/lib/checkUser", () => ({
  checkUser: vi.fn(),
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
    it("should charge 1 credit per generation", () => {
      expect(CREDIT_COST_PER_GENERATION).toBe(1);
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

    it("compresses and restores workspace FileData round-trip and prunes snapshots beyond latest 5", async () => {
      const {
        MAX_WORKSPACE_SNAPSHOTS,
        compressWorkspaceFileData,
        decompressWorkspaceFileData,
        hydrateWorkspaceMessages,
        createPrunedWorkspaceSnapshot,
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

      mockWorkspaceSnapshotCreate.mockResolvedValueOnce({ id: "snap_7" });
      mockWorkspaceSnapshotFindMany.mockResolvedValueOnce(
        Array.from({ length: 7 }, (_, i) => ({
          id: `snap_${7 - i}`,
          version: 7 - i,
          source: "generate",
          summary: `Turn ${7 - i}`,
          title: "App",
          createdAt: new Date(Date.now() - i * 1000),
        }))
      );
      mockWorkspaceSnapshotDeleteMany.mockResolvedValueOnce({ count: 2 });

      const retained = await createPrunedWorkspaceSnapshot({
        workspaceId: "ws_1",
        version: 7,
        source: "generate",
        summary: "Turn 7",
        fileData,
      });

      expect(retained).toHaveLength(MAX_WORKSPACE_SNAPSHOTS);
      expect(mockWorkspaceSnapshotDeleteMany).toHaveBeenCalledWith({
        where: { id: { in: ["snap_2", "snap_1"] } },
      });
    });

    it("enforces optimistic version locking in updateWorkspaceFileData and restores checkpoints via revertWorkspaceSnapshot", async () => {
      const { updateWorkspaceFileData, revertWorkspaceSnapshot } = await import("@/actions/workspace");
      const { compressWorkspaceFileData } = await import("@/lib/workspace-persistence");

      mockAuth.mockResolvedValue({ userId: "clerk_owner" });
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

      // Revert to snapshot v2
      const savedFileData: FileData = {
        title: "Restored App",
        files: { "/src/App.jsx": { code: "export default function App() { return <main>v2</main>; }" } },
        dependencies: { react: "^19.0.0" },
      };
      mockWorkspaceFindUnique.mockResolvedValueOnce({ id: "ws_1", title: "Restored App", version: 4 });
      mockWorkspaceSnapshotFindFirst.mockResolvedValueOnce({
        id: "snap_v2",
        version: 2,
        title: "Restored App",
        fileDataGzip: compressWorkspaceFileData(savedFileData),
      });
      mockWorkspaceUpdate.mockResolvedValueOnce({ version: 5, title: "Restored App" });
      mockWorkspaceSnapshotCreate.mockResolvedValueOnce({ id: "snap_v5" });
      mockWorkspaceSnapshotFindMany.mockResolvedValueOnce([
        {
          id: "snap_v5",
          version: 5,
          source: "revert",
          summary: "Restored v2",
          title: "Restored App",
          createdAt: new Date(),
        },
      ]);

      const reverted = await revertWorkspaceSnapshot("ws_1", "snap_v2");
      expect(reverted.success).toBe(true);
      expect(reverted.version).toBe(5);
      expect(reverted.fileData?.files["/src/App.jsx"].code).toContain("v2");
      expect(mockRevalidatePath).toHaveBeenCalledWith("/projects");
    });
  });
});
