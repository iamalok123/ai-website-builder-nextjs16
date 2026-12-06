import { describe, it, expect, vi, beforeEach } from "vitest";

const mockAuth = vi.fn();
const mockRedirect = vi.fn((url: string) => {
  throw new Error(`NEXT_REDIRECT:${url}`);
});
const mockRevalidatePath = vi.fn();
const mockCheckUser = vi.fn();
const mockUserFindUnique = vi.fn();
const mockWorkspaceFindFirst = vi.fn();
const mockWorkspaceDeleteMany = vi.fn();
const mockStorageRemove = vi.fn();

vi.mock("@clerk/nextjs/server", () => ({
  auth: () => mockAuth(),
}));

vi.mock("next/navigation", () => ({
  redirect: (url: string) => mockRedirect(url),
}));

vi.mock("next/cache", () => ({
  revalidatePath: (...args: unknown[]) => mockRevalidatePath(...args),
}));

vi.mock("@/lib/checkUser", () => ({
  checkUser: () => mockCheckUser(),
}));

vi.mock("@/lib/prisma", () => ({
  db: {
    user: {
      findUnique: (...args: unknown[]) => mockUserFindUnique(...args),
    },
    workspace: {
      findFirst: (...args: unknown[]) => mockWorkspaceFindFirst(...args),
      deleteMany: (...args: unknown[]) => mockWorkspaceDeleteMany(...args),
    },
  },
}));

vi.mock("@supabase/supabase-js", () => ({
  createClient: () => ({
    storage: {
      from: () => ({
        remove: (...args: unknown[]) => mockStorageRemove(...args),
      }),
    },
  }),
}));

describe("Real Project Server Actions (actions/projects.ts)", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    process.env.NEXT_PUBLIC_SUPABASE_URL = "https://demo.supabase.co";
    process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY = "anon-key";
  });

  it("redirects unauthenticated callers and queries summary fields without full messages JSONB", async () => {
    const { getUserProjects } = await import("@/actions/projects");

    mockAuth.mockResolvedValueOnce({ userId: null });
    await expect(getUserProjects()).rejects.toThrow("NEXT_REDIRECT:/");

    mockAuth.mockResolvedValueOnce({ userId: "clerk_1" });
    const now = new Date("2026-12-01T10:00:00Z");
    mockUserFindUnique.mockResolvedValueOnce({
      workspaces: [
        {
          id: "ws_1",
          title: "CRM App",
          firstPrompt: "Build a CRM with pipeline",
          messageCount: 4,
          createdAt: now,
          updatedAt: now,
        },
      ],
    });

    const projects = await getUserProjects();
    expect(projects).toEqual([
      {
        id: "ws_1",
        title: "CRM App",
        firstPrompt: "Build a CRM with pipeline",
        createdAt: now,
        updatedAt: now,
        messageCount: 4,
      },
    ]);

    const selectArg = mockUserFindUnique.mock.calls[0]?.[0]?.select?.workspaces?.select;
    expect(selectArg).toBeDefined();
    expect(selectArg.messages).toBeUndefined();
    expect(selectArg.fileData).toBeUndefined();
    expect(selectArg.firstPrompt).toBe(true);
    expect(selectArg.messageCount).toBe(true);
  });

  it("enforces ownership in deleteProject, returns not-found when count=0, and cleans up orphaned Supabase assets", async () => {
    const { deleteProject } = await import("@/actions/projects");

    mockAuth.mockResolvedValueOnce({ userId: null });
    expect(await deleteProject("ws_1")).toEqual({ success: false, error: "Unauthorized" });

    mockAuth.mockResolvedValue({ userId: "clerk_owner" });
    mockUserFindUnique.mockResolvedValue({ id: "db_owner" });

    mockWorkspaceFindFirst.mockResolvedValueOnce(null);
    mockWorkspaceDeleteMany.mockResolvedValueOnce({ count: 0 });
    const notFound = await deleteProject("ws_other");
    expect(notFound.success).toBe(false);
    expect(notFound.error).toContain("not found");

    mockWorkspaceFindFirst.mockResolvedValueOnce({
      id: "ws_owned",
      messages: [
        {
          role: "user",
          content: "Use this mockup",
          attachedFiles: [
            {
              name: "hero.webp",
              type: "image/webp",
              size: 1200,
              url: "https://demo.supabase.co/storage/v1/object/public/workspace-images/db_owner/ws_owned/hero.webp",
            },
            {
              name: "other_user.webp",
              type: "image/webp",
              size: 1200,
              url: "https://demo.supabase.co/storage/v1/object/public/workspace-images/other_user/ws_x/evil.webp",
            },
          ],
        },
      ],
    });
    mockWorkspaceDeleteMany.mockResolvedValueOnce({ count: 1 });
    mockStorageRemove.mockResolvedValueOnce({ data: [], error: null });

    const ok = await deleteProject("ws_owned");
    expect(ok).toEqual({ success: true });
    expect(mockWorkspaceDeleteMany).toHaveBeenCalledWith({
      where: { id: "ws_owned", userId: "db_owner" },
    });
    expect(mockStorageRemove).toHaveBeenCalledWith(["db_owner/ws_owned/hero.webp"]);
    expect(mockRevalidatePath).toHaveBeenCalledWith("/projects");
  });
});
