import { describe, it, expect, vi, beforeEach } from "vitest";

const mockAuth = vi.fn();
const mockCheckUser = vi.fn();
const mockKillE2bSandbox = vi.fn();
const mockRevalidatePath = vi.fn();
const mockWorkspaceFindFirst = vi.fn();
const mockWorkspaceDeleteMany = vi.fn();

vi.mock("@clerk/nextjs/server", () => ({
  auth: () => mockAuth(),
}));

vi.mock("next/cache", () => ({
  revalidatePath: (...args: unknown[]) => mockRevalidatePath(...args),
}));

vi.mock("next/navigation", () => ({
  redirect: vi.fn(),
}));

vi.mock("@/lib/checkUser", () => ({
  checkUser: () => mockCheckUser(),
}));

vi.mock("@/lib/e2b", () => ({
  killE2bSandbox: (...args: unknown[]) => mockKillE2bSandbox(...args),
}));

vi.mock("@/lib/prisma", () => ({
  db: {
    user: {
      findUnique: vi.fn().mockResolvedValue({ id: "db_user_1" }),
    },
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
    mockCheckUser.mockResolvedValue({ id: "db_user_1" });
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
