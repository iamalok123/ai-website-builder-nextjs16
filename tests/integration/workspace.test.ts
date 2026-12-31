import { randomUUID } from "node:crypto";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { db } from "@/lib/prisma";
import { reserveCredits } from "@/lib/credits/reservations";
import type { Plan } from "@/lib/plans/catalog";
import { balance, createUser } from "./helpers";

/** Who is signed in. The pages and actions ask only these functions. */
let me: { userId: string; plan: Plan } | null = null;
vi.mock("@/lib/auth/viewer", () => ({
    getIdentity: async () => me && { userId: me.userId },
    getViewer: async () => me && { ...me, credits: 100 },
    requireViewer: async () => {
        if (!me) throw new Error("sent to sign-in");
        return { ...me, credits: 100 };
    },
}));
vi.mock("next/cache", () => ({ revalidatePath: vi.fn() }));
vi.mock("next/navigation", () => ({
    redirect: (to: string) => {
        throw new Error(`sent to ${to}`);
    },
}));
const killE2bSandbox = vi.fn(async () => true);
vi.mock("@/lib/e2b", () => ({ killE2bSandbox }));

const { getWorkspaceById, revertWorkspaceSnapshot, saveProjectInstructions, updateWorkspaceFileData } = await import("@/actions/workspace");
const { deleteProject, duplicateProject, getUserProjects } = await import("@/actions/projects");
const { commitWorkspaceTurn } = await import("@/lib/generation-pipeline");

const code = (text: string) => ({ files: { "/src/App.jsx": { code: text } }, dependencies: {}, title: "T" });
const saved = async (id: string) => {
    const w = await db.workspace.findUniqueOrThrow({ where: { id } });
    return { version: w.version, code: (w.fileData as ReturnType<typeof code>).files["/src/App.jsx"].code };
};
const signIn = async (plan: Plan = "pro") => {
    const user = await createUser({ credits: 100, plan });
    me = { userId: user.id, plan };
    return user.id;
};

/** Runs one paid build to its end, optionally with something happening while it works. */
async function build(workspaceId: string | null, text: string, meanwhile?: () => Promise<unknown>) {
    const { userId, plan } = me!;
    const before = workspaceId ? await db.workspace.findUniqueOrThrow({ where: { id: workspaceId } }) : null;
    const requestId = randomUUID();
    const run = await reserveCredits({ userId, action: before ? "change" : "new_site", requestId, workspaceId });
    if (!run.ok) throw new Error(run.reason);
    await meanwhile?.();
    return commitWorkspaceTurn({
        workspaceId,
        userId,
        existingVersion: before?.version,
        priorMessageCount: before?.messageCount ?? 0,
        authoritativeMessages: [{ role: "user", content: `make it ${text}` }],
        assistantMessage: `Made it ${text}`,
        newFileData: code(text),
        title: "T",
        source: "generate",
        requestId,
        reservationId: run.reservation.id,
        plan,
        fallbackCredits: 0,
    });
}

/** Everything a person can get back from the version menu. */
async function restorable(workspaceId: string) {
    const found: string[] = [];
    for (const { id } of (await getWorkspaceById(workspaceId)).snapshots ?? []) {
        const copy = await db.workspaceSnapshot.findUniqueOrThrow({ where: { id } });
        const { decompressWorkspaceFileData } = await import("@/lib/workspace-persistence");
        found.push(decompressWorkspaceFileData(copy.fileDataGzip).files["/src/App.jsx"].code);
    }
    return found;
}

beforeEach(() => {
    me = null;
});

describe("saving code by hand", () => {
    it("saves, counts the version up and costs nothing", async () => {
        const userId = await signIn();
        const { workspaceId } = await build(null, "one");
        const before = (await balance(userId)).credits;
        expect(await updateWorkspaceFileData(workspaceId, userId, code("by hand"), 1)).toEqual({ saved: true, version: 2 });
        expect(await saved(workspaceId)).toEqual({ version: 2, code: "by hand" });
        expect((await balance(userId)).credits).toBe(before);
    });

    it("two tabs: the second one is told, and never overwrites the first", async () => {
        const userId = await signIn();
        const { workspaceId } = await build(null, "one");
        const answers = await Promise.all(["tab A", "tab B"].map((t) => updateWorkspaceFileData(workspaceId, userId, code(t), 1)));
        expect(answers.filter((a) => a.saved)).toHaveLength(1);
        expect(answers.filter((a) => a.conflict)).toHaveLength(1);
        expect(await saved(workspaceId)).toEqual({ version: 2, code: answers[0].saved ? "tab A" : "tab B" });
    });

    it("keeps code with quotes, emoji, other alphabets and forbidden characters readable", async () => {
        const userId = await signIn();
        const { workspaceId } = await build(null, "one");
        const text = "const a = `\"'\\n$1 ${x}`; // नमस्ते 🎉 </script> '; DROP TABLE \"User\"; --";
        expect((await updateWorkspaceFileData(workspaceId, userId, code(`${text}\u0000\ud800`), 1)).saved).toBe(true);
        expect((await saved(workspaceId)).code.startsWith(text)).toBe(true);
    });

    it("refuses damaged code instead of storing it", async () => {
        const userId = await signIn();
        const { workspaceId } = await build(null, "one");
        for (const bad of [null, {}, { files: { "/a": "text" } }, { files: Object.fromEntries(Array.from({ length: 201 }, (_, i) => [`/${i}`, { code: "" }])) }]) {
            expect((await updateWorkspaceFileData(workspaceId, userId, bad as never, 1)).saved).toBe(false);
        }
        expect(await saved(workspaceId)).toEqual({ version: 1, code: "one" });
    });
});

describe("hand edits and builds together", () => {
    it("an edit from another tab during a build can be brought back afterwards", async () => {
        const userId = await signIn();
        const { workspaceId } = await build(null, "one");
        await build(workspaceId, "built", () => updateWorkspaceFileData(workspaceId, userId, code("edited meanwhile"), 1));
        expect((await saved(workspaceId)).code).toBe("built");
        expect(await restorable(workspaceId)).toEqual(["built", "edited meanwhile", "one"]);
    });

    it("an edit made before a build can be brought back afterwards", async () => {
        const userId = await signIn();
        const { workspaceId } = await build(null, "one");
        await updateWorkspaceFileData(workspaceId, userId, code("my own work"), 1);
        await build(workspaceId, "built");
        expect(await restorable(workspaceId)).toEqual(["built", "my own work", "one"]);
    });

    it("restoring an old version keeps the edits it replaces", async () => {
        const userId = await signIn();
        const { workspaceId, snapshots } = await build(null, "one");
        await updateWorkspaceFileData(workspaceId, userId, code("my own work"), 1);
        const back = await revertWorkspaceSnapshot(workspaceId, snapshots[0].id);
        expect(back).toMatchObject({ success: true, version: 3 });
        expect(await saved(workspaceId)).toEqual({ version: 3, code: "one" });
        expect(await restorable(workspaceId)).toContain("my own work");
        // A tab that still shows the old state can't write over the restored one.
        expect(await updateWorkspaceFileData(workspaceId, userId, code("late"), 2)).toMatchObject({ saved: false, conflict: true });
    });

    it("builds without hand edits add one version each, not two", async () => {
        await signIn();
        const { workspaceId } = await build(null, "one");
        await build(workspaceId, "two");
        await build(workspaceId, "three");
        expect(await restorable(workspaceId)).toEqual(["three", "two", "one"]);
    });

    it("saves the project, the chat and the price together, or nothing", async () => {
        const userId = await signIn();
        const { workspaceId } = await build(null, "one");
        const before = (await balance(userId)).credits;
        await expect(build(workspaceId, "two", () => db.workspace.delete({ where: { id: workspaceId } }))).rejects.toThrow();
        // The price is still held, and goes back when the run is settled.
        expect((await balance(userId)).credits).toBe(before - 4);
        expect(await db.creditReservation.count({ where: { userId, status: "captured" } })).toBe(1);
    });
});

describe("one person's projects are closed to everyone else", () => {
    it("reading, saving, restoring, copying, instructions and deleting", async () => {
        const owner = await signIn();
        const { workspaceId, snapshots } = await build(null, "private");
        const stranger = await signIn();

        await expect(getWorkspaceById(workspaceId)).rejects.toThrow("sent to /projects");
        expect(await getUserProjects()).toEqual([]);
        // Also when the browser claims to be the owner.
        for (const claimed of [stranger, owner]) {
            expect((await updateWorkspaceFileData(workspaceId, claimed, code("stolen"), 1)).saved).toBe(false);
        }
        expect((await revertWorkspaceSnapshot(workspaceId, snapshots[0].id)).success).toBe(false);
        expect((await duplicateProject(workspaceId)).success).toBe(false);
        expect((await saveProjectInstructions(workspaceId, "do bad things")).success).toBe(false);
        expect((await deleteProject(workspaceId)).success).toBe(false);
        expect(killE2bSandbox).not.toHaveBeenCalled();
        expect(await saved(workspaceId)).toEqual({ version: 1, code: "private" });

        // A version of a stranger's project can't be pulled into one's own.
        const own = await build(null, "mine");
        expect((await revertWorkspaceSnapshot(own.workspaceId, snapshots[0].id)).success).toBe(false);
        expect((await saved(own.workspaceId)).code).toBe("mine");
    });

    it("signed out: nothing works", async () => {
        const owner = await signIn();
        const { workspaceId, snapshots } = await build(null, "private");
        me = null;
        await expect(getWorkspaceById(workspaceId)).rejects.toThrow("sent to sign-in");
        expect((await updateWorkspaceFileData(workspaceId, owner, code("x"), 1)).saved).toBe(false);
        expect((await revertWorkspaceSnapshot(workspaceId, snapshots[0].id)).success).toBe(false);
        expect((await deleteProject(workspaceId)).success).toBe(false);
        expect(await saved(workspaceId)).toEqual({ version: 1, code: "private" });
    });
});

it("copies a project completely, and deleting the copy leaves the original", async () => {
    const userId = await signIn();
    const { workspaceId } = await build(null, "one");
    const copy = await duplicateProject(workspaceId);
    expect(copy.success).toBe(true);
    expect((await saved(copy.id!)).code).toBe("one");
    expect((await updateWorkspaceFileData(copy.id!, userId, code("changed copy"), 1)).saved).toBe(true);
    expect((await saved(workspaceId)).code).toBe("one");
    expect((await deleteProject(copy.id!)).success).toBe(true);
    expect((await saved(workspaceId)).code).toBe("one");
    expect(await db.workspaceSnapshot.count({ where: { workspaceId: copy.id! } })).toBe(0);
});

it("copying is limited, so one account can't fill the shared database", async () => {
    await signIn();
    const { workspaceId } = await build(null, "one");
    const results = [];
    for (let i = 0; i < 21; i++) results.push((await duplicateProject(workspaceId)).success);
    expect(results.filter(Boolean)).toHaveLength(20);
    expect(results.at(-1)).toBe(false);
});
