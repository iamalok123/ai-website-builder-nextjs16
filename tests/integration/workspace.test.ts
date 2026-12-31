import { randomUUID } from "node:crypto";
import { gunzipSync } from "node:zlib";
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
    unauthorized: () => new Response(null, { status: 401 }),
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

const { getWorkspaceById, goBackToVersion, saveProjectInstructions, updateWorkspaceFileData } = await import("@/actions/workspace");
const { deleteProject, duplicateProject, getUserProjects } = await import("@/actions/projects");
const { GET: getVersion } = await import("@/app/api/workspace/[id]/versions/[number]/route");
const { claimProject } = await import("@/lib/project-versions");
const { resetRateLimits } = await import("@/lib/rate-limit");
const { settleUnsavedRun } = await import("@/lib/run-reconcile");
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
    const chatBefore = (before?.messages ?? []) as { role: "user" | "assistant"; content: string }[];
    const requestId = randomUUID();
    const run = await reserveCredits({ userId, action: before ? "change" : "new_site", requestId, workspaceId });
    if (!run.ok) throw new Error(run.reason);
    await meanwhile?.();
    return commitWorkspaceTurn({
        workspaceId,
        userId,
        priorMessageCount: before?.messageCount ?? 0,
        authoritativeMessages: [...chatBefore, { role: "user", content: `make it ${text}` }],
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

/** What opening a version shows, asked the way the browser asks. */
async function look(workspaceId: string, number: number | string) {
    const response = await getVersion(new Request("http://test"), { params: Promise.resolve({ id: workspaceId, number: String(number) }) });
    if (!response.ok) return response.status;
    // Next.js compresses answers itself. Doing it here too would make them unreadable.
    expect(response.headers.get("content-encoding")).toBeNull();
    const files = (await response.json()) as ReturnType<typeof code>;
    return files.files["/src/App.jsx"].code;
}

/** Every version a person can open, oldest first. */
async function versions(workspaceId: string) {
    const list = ((await getWorkspaceById(workspaceId)).snapshots ?? []).map((v) => v.number).sort((a, b) => a - b);
    return Promise.all(list.map(async (number) => `V${number} ${await look(workspaceId, number)}`));
}

const chat = async (workspaceId: string) => ((await getWorkspaceById(workspaceId)).messages as { content: string }[]).map((m) => m.content);

beforeEach(() => {
    resetRateLimits();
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
    it("an edit from another tab during a build is kept in the version it was made on", async () => {
        const userId = await signIn();
        const { workspaceId } = await build(null, "one");
        await build(workspaceId, "built", () => updateWorkspaceFileData(workspaceId, userId, code("edited meanwhile"), 1));
        expect((await saved(workspaceId)).code).toBe("built");
        expect(await versions(workspaceId)).toEqual(["V1 edited meanwhile", "V2 built"]);
    });

    it("an edit made before a build is kept too, and never becomes a version of its own", async () => {
        const userId = await signIn();
        const { workspaceId } = await build(null, "one");
        await updateWorkspaceFileData(workspaceId, userId, code("my own work"), 1);
        expect(await versions(workspaceId)).toEqual(["V1 one"]);
        await build(workspaceId, "built");
        expect(await versions(workspaceId)).toEqual(["V1 my own work", "V2 built"]);
    });

    it("edits by hand can be undone, back to what was built", async () => {
        const userId = await signIn();
        const { workspaceId } = await build(null, "one");
        await updateWorkspaceFileData(workspaceId, userId, code("broken by hand"), 1);
        expect(await goBackToVersion(workspaceId, 1, 2)).toMatchObject({ success: true, version: 3, snapshots: [{ number: 1, version: 3 }] });
        expect(await saved(workspaceId)).toEqual({ version: 3, code: "one" });
        expect(await chat(workspaceId)).toEqual(["make it one", "Made it one"]);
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

describe("versions", () => {
    /** V1 one, V2 two, V3 three. */
    async function threeVersions(plan: Plan = "pro") {
        const userId = await signIn(plan);
        const { workspaceId } = await build(null, "one");
        await build(workspaceId, "two");
        await build(workspaceId, "three");
        return { userId, workspaceId };
    }

    it("every finished build is the next version, also after going back", async () => {
        const { workspaceId } = await threeVersions();
        expect(await versions(workspaceId)).toEqual(["V1 one", "V2 two", "V3 three"]);

        expect(await goBackToVersion(workspaceId, 1, 3)).toMatchObject({ success: true, fileData: code("one"), snapshots: [{ number: 1 }] });
        expect(await saved(workspaceId)).toEqual({ version: 4, code: "one" });
        expect(await versions(workspaceId)).toEqual(["V1 one"]);
        expect(await chat(workspaceId)).toEqual(["make it one", "Made it one"]);

        await build(workspaceId, "other two");
        expect(await versions(workspaceId)).toEqual(["V1 one", "V2 other two"]);
        expect(await chat(workspaceId)).toEqual(["make it one", "Made it one", "make it other two", "Made it other two"]);
    });

    it("going back really deletes: no code and no chat of the later versions stays in the database", async () => {
        const { workspaceId } = await threeVersions();
        await goBackToVersion(workspaceId, 2, 3);
        const row = await db.workspace.findUniqueOrThrow({ where: { id: workspaceId }, include: { messageRecords: true, snapshots: true } });
        expect(row.snapshots).toHaveLength(2);
        expect(row.messageRecords).toHaveLength(4);
        expect(row.messageCount).toBe(4);
        const { snapshots, ...rest } = row;
        expect(JSON.stringify(rest)).not.toContain("three");
        expect(snapshots.map((s) => gunzipSync(s.fileDataGzip).toString()).join()).not.toContain("three");
    });

    it("costs nothing and returns nothing", async () => {
        const { userId, workspaceId } = await threeVersions();
        const before = await balance(userId);
        await goBackToVersion(workspaceId, 1, 3);
        expect(await balance(userId)).toEqual(before);
    });

    it("looking at a version changes nothing", async () => {
        const { workspaceId } = await threeVersions();
        const before = await db.workspace.findUniqueOrThrow({ where: { id: workspaceId } });
        expect(await look(workspaceId, 1)).toBe("one");
        expect(await db.workspace.findUniqueOrThrow({ where: { id: workspaceId } })).toEqual(before);
    });

    it("a build that fails or is stopped makes no version", async () => {
        const { userId, workspaceId } = await threeVersions();
        const requestId = randomUUID();
        const run = await reserveCredits({ userId, action: "change", requestId, workspaceId });
        await claimProject({ workspaceId, userId, requestId, version: 3 });
        if (!run.ok) throw new Error(run.reason);
        await settleUnsavedRun({ reservationId: run.reservation.id, reason: "failed", workspaceId, userId, requestId, contextLabel: "test", codeShown: true });
        expect(await versions(workspaceId)).toEqual(["V1 one", "V2 two", "V3 three"]);
        expect(await chat(workspaceId)).toHaveLength(6);
    });

    it("refuses while a build is running, and works again once its server is gone", async () => {
        const { userId, workspaceId } = await threeVersions();
        expect(await claimProject({ workspaceId, userId, requestId: "r", version: 3 })).toBe(true);
        expect(await goBackToVersion(workspaceId, 1, 3)).toMatchObject({ success: false, error: expect.stringContaining("running") });
        expect(await saved(workspaceId)).toEqual({ version: 3, code: "three" });

        await db.$executeRaw`UPDATE "Workspace" SET "updatedAt" = now() AT TIME ZONE 'utc' - interval '5 minutes' WHERE id = ${workspaceId}`;
        expect((await goBackToVersion(workspaceId, 1, 3)).success).toBe(true);
    });

    it("a build can't start on a project that changed after it was read", async () => {
        const { userId, workspaceId } = await threeVersions();
        await goBackToVersion(workspaceId, 1, 3);
        expect(await claimProject({ workspaceId, userId, requestId: "r", version: 3 })).toBe(false);
    });

    it("a build that worked on deleted chat is not saved, and costs nothing", async () => {
        const { workspaceId } = await threeVersions();
        await expect(build(workspaceId, "four", () => goBackToVersion(workspaceId, 1, 3))).rejects.toThrow("changed in another tab");
        expect(await versions(workspaceId)).toEqual(["V1 one"]);
        expect(await saved(workspaceId)).toEqual({ version: 4, code: "one" });
    });

    it("saving the same build again, after its first answer got lost, changes nothing", async () => {
        const { userId } = await threeVersions();
        const { workspaceId } = await build(null, "one");
        const requestId = randomUUID();
        const run = await reserveCredits({ userId, action: "change", requestId, workspaceId });
        if (!run.ok) throw new Error(run.reason);
        const turn = {
            workspaceId, userId, requestId, priorMessageCount: 2, assistantMessage: "Made it two", newFileData: code("two"), title: "T",
            authoritativeMessages: [{ role: "user" as const, content: "make it one" }, { role: "assistant" as const, content: "Made it one" }, { role: "user" as const, content: "make it two" }],
            source: "generate" as const, reservationId: run.reservation.id, plan: "pro" as const, fallbackCredits: 0,
        };
        const first = await commitWorkspaceTurn(turn);
        expect(await commitWorkspaceTurn(turn)).toEqual(first);
        expect(await versions(workspaceId)).toEqual(["V1 one", "V2 two"]);
    });

    it("a page that shows an older state deletes nothing", async () => {
        const { userId, workspaceId } = await threeVersions();
        await updateWorkspaceFileData(workspaceId, userId, code("typed elsewhere"), 3);
        expect(await goBackToVersion(workspaceId, 1, 3)).toMatchObject({ success: false, conflict: true });
        expect(await versions(workspaceId)).toHaveLength(3);
        expect((await saved(workspaceId)).code).toBe("typed elsewhere");
    });

    it("pressed many times at once, it happens once", async () => {
        const { workspaceId } = await threeVersions();
        const answers = await Promise.all([1, 2, 1, 2, 1].map((number) => goBackToVersion(workspaceId, number, 3)));
        expect(answers.filter((a) => a.success)).toHaveLength(1);
        expect((await saved(workspaceId)).version).toBe(4);
        const left = await versions(workspaceId);
        expect(await chat(workspaceId)).toHaveLength(left.length * 2);
    });

    it("going back and saving an edit at the same moment: one wins, and the other is told", async () => {
        for (let i = 0; i < 5; i++) {
            const { userId, workspaceId } = await threeVersions();
            const [back, edit] = await Promise.all([
                goBackToVersion(workspaceId, 1, 3),
                updateWorkspaceFileData(workspaceId, userId, code("edit"), 3),
            ]);
            expect([back.success, edit.saved].filter(Boolean)).toHaveLength(1);
            expect((await saved(workspaceId)).code).toBe(back.success ? "one" : "edit");
        }
    });

    it("keeps as many versions as the plan includes, with their numbers", async () => {
        const { workspaceId } = await threeVersions("free");
        for (const text of ["four", "five", "six", "seven"]) {
            await db.user.update({ where: { id: me!.userId }, data: { credits: 100 } });
            await build(workspaceId, text);
        }
        expect(await versions(workspaceId)).toEqual(["V3 three", "V4 four", "V5 five", "V6 six", "V7 seven"]);
        expect(await db.workspaceSnapshot.count({ where: { workspaceId } })).toBe(5);
        expect(await look(workspaceId, 1)).toBe(404);
        expect((await goBackToVersion(workspaceId, 1, 7)).success).toBe(false);
        expect((await goBackToVersion(workspaceId, 3, 7)).success).toBe(true);
        expect(await chat(workspaceId)).toHaveLength(6);
    });

    it("a smaller plan shows fewer versions but deletes none in one go", async () => {
        const { workspaceId } = await threeVersions("standard");
        for (const text of ["four", "five", "six", "seven"]) await build(workspaceId, text);
        me = { ...me!, plan: "free" };
        expect((await getWorkspaceById(workspaceId)).snapshots?.map((v) => v.number)).toEqual([7, 6, 5, 4, 3]);
        expect(await look(workspaceId, 2)).toBe(404);
        expect((await goBackToVersion(workspaceId, 2, 7)).success).toBe(false);
        expect(await db.workspaceSnapshot.count({ where: { workspaceId } })).toBe(7);
    });

    it("projects from before versions had numbers keep working", async () => {
        const userId = await signIn();
        // Chat only in the old column, and no saved version at all.
        const { id } = await db.workspace.create({
            data: { userId, title: "Old", fileData: code("old"), messages: [{ role: "user", content: "a" }, { role: "assistant", content: "b" }], messageCount: 2 },
        });
        expect(await versions(id)).toEqual([]);
        const run = await reserveCredits({ userId, action: "change", requestId: "old", workspaceId: id });
        if (!run.ok) throw new Error(run.reason);
        await commitWorkspaceTurn({
            workspaceId: id, userId, requestId: "old", priorMessageCount: 0, assistantMessage: "d", newFileData: code("new"), title: "Old",
            authoritativeMessages: [{ role: "user", content: "a" }, { role: "assistant", content: "b" }, { role: "user", content: "c" }],
            source: "generate", reservationId: run.reservation.id, plan: "pro", fallbackCredits: 0,
        });
        expect(await versions(id)).toEqual(["V1 old", "V2 new"]);
        expect((await goBackToVersion(id, 1, 2)).success).toBe(true);
        expect(await chat(id)).toEqual(["a", "b"]);
    });

    it("refuses made-up numbers and ids", async () => {
        const { workspaceId } = await threeVersions();
        for (const bad of [0, -1, 1.5, NaN, Infinity, 4, 1e9, "1", null, undefined, { gt: 0 }, "1; DROP TABLE"]) {
            expect((await goBackToVersion(workspaceId, bad as never, 3)).success, String(bad)).toBe(false);
            if (bad !== "1") expect(await look(workspaceId, String(bad)), String(bad)).toBe(404);
        }
        for (const bad of [{}, null, "", "x".repeat(500), { not: "" }]) expect((await goBackToVersion(bad as never, 1, 3)).success).toBe(false);
        for (const bad of [undefined, null, "3", -1, 2]) expect((await goBackToVersion(workspaceId, 1, bad as never)).success).toBe(false);
        expect(await versions(workspaceId)).toHaveLength(3);
    });

    it("is limited, so one account can't keep the small server busy", async () => {
        const { workspaceId } = await threeVersions();
        const looks = [];
        for (let i = 0; i < 61; i++) looks.push(await look(workspaceId, 1));
        expect(looks.at(-2)).toBe("one");
        expect(looks.at(-1)).toBe(429);
        for (let i = 0; i < 20; i++) await goBackToVersion(workspaceId, 1, 999);
        expect(await goBackToVersion(workspaceId, 1, 3)).toMatchObject({ success: false, error: expect.stringContaining("Too many") });
    });

    it("a copied project starts with its copy as V1", async () => {
        const { workspaceId } = await threeVersions();
        const { id } = await duplicateProject(workspaceId);
        await build(id!, "changed copy");
        expect(await versions(id!)).toEqual(["V1 three", "V2 changed copy"]);
        expect(await versions(workspaceId)).toHaveLength(3);
    });
});

describe("one person's projects are closed to everyone else", () => {
    it("reading, saving, restoring, copying, instructions and deleting", async () => {
        const owner = await signIn();
        const { workspaceId } = await build(null, "private");
        const stranger = await signIn();

        await expect(getWorkspaceById(workspaceId)).rejects.toThrow("sent to /projects");
        expect(await getUserProjects()).toEqual([]);
        // Also when the browser claims to be the owner.
        for (const claimed of [stranger, owner]) {
            expect((await updateWorkspaceFileData(workspaceId, claimed, code("stolen"), 1)).saved).toBe(false);
        }
        expect((await goBackToVersion(workspaceId, 1, 1)).success).toBe(false);
        expect(await look(workspaceId, 1)).toBe(404);
        expect((await duplicateProject(workspaceId)).success).toBe(false);
        expect((await saveProjectInstructions(workspaceId, "do bad things")).success).toBe(false);
        expect((await deleteProject(workspaceId)).success).toBe(false);
        expect(killE2bSandbox).not.toHaveBeenCalled();
        expect(await saved(workspaceId)).toEqual({ version: 1, code: "private" });

    });

    it("signed out: nothing works", async () => {
        const owner = await signIn();
        const { workspaceId } = await build(null, "private");
        me = null;
        await expect(getWorkspaceById(workspaceId)).rejects.toThrow("sent to sign-in");
        expect((await updateWorkspaceFileData(workspaceId, owner, code("x"), 1)).saved).toBe(false);
        expect((await goBackToVersion(workspaceId, 1, 1)).success).toBe(false);
        expect(await look(workspaceId, 1)).toBe(401);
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
