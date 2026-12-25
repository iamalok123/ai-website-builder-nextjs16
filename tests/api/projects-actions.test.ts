import { describe, it, expect, vi, beforeEach } from "vitest";

const mockAuth = vi.fn();
const mockKillE2bSandbox = vi.fn();
const mockRevalidatePath = vi.fn();
const mockWorkspaceFindFirst = vi.fn();
const mockWorkspaceDeleteMany = vi.fn();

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

vi.mock("next/cache", () => ({
  revalidatePath: (...args: unknown[]) => mockRevalidatePath(...args),
}));

vi.mock("next/navigation", () => ({
  redirect: vi.fn(),
}));

vi.mock("@/lib/e2b", () => ({
  killE2bSandbox: (...args: unknown[]) => mockKillE2bSandbox(...args),
}));

vi.mock("@/lib/prisma", () => ({
  db: {
    $queryRaw: vi.fn().mockResolvedValue([]),
    workspace: {
      findFirst: (...args: unknown[]) => mockWorkspaceFindFirst(...args),
      deleteMany: (...args: unknown[]) => mockWorkspaceDeleteMany(...args),
    },
  },
}));

describe("actions/projects deleteProject cleanup", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mockAuth.mockResolvedValue({ userId: "clerk_1" });
  });

  it("terminates active workspace sandbox after deleting an owned project", async () => {
    const { deleteProject } = await import("@/actions/projects");

    mockWorkspaceFindFirst.mockResolvedValueOnce({
      id: "ws_del_1",
      sandboxId: "sb_orphan_99",
      messages: [],
      messageRecords: [],
    });
    mockWorkspaceDeleteMany.mockResolvedValueOnce({ count: 1 });
    mockKillE2bSandbox.mockResolvedValueOnce(true);

    const res = await deleteProject("ws_del_1");

    expect(res).toEqual({ success: true });
    expect(mockKillE2bSandbox).toHaveBeenCalledWith("sb_orphan_99");
    expect(mockRevalidatePath).toHaveBeenCalledWith("/projects");
  });

  it("completes project deletion gracefully even if E2B sandbox cleanup fails", async () => {
    const { deleteProject } = await import("@/actions/projects");

    mockWorkspaceFindFirst.mockResolvedValueOnce({
      id: "ws_del_2",
      sandboxId: "sb_gone",
      messages: [],
      messageRecords: [],
    });
    mockWorkspaceDeleteMany.mockResolvedValueOnce({ count: 1 });
    mockKillE2bSandbox.mockRejectedValueOnce(new Error("Already terminated"));

    const res = await deleteProject("ws_del_2");

    expect(res).toEqual({ success: true });
    expect(mockKillE2bSandbox).toHaveBeenCalledWith("sb_gone");
  });
});
