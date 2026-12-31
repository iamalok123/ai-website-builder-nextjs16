import { describe, expect, it } from "vitest";
import { chatUpTo, countVersions, versionLabel, versionsAfter } from "@/lib/versions";
import type { AgentRunMode, Message } from "@/types/workspace";

const chat = (roles: string): Message[] =>
    [...roles].map((role, i) => ({ role: role === "a" ? "assistant" : "user", content: `${role}${i}` }));

describe("versions", () => {
    it("counts replies, not questions", () => {
        expect(countVersions([])).toBe(0);
        expect(countVersions(chat("u"))).toBe(0);
        expect(countVersions(chat("uauau"))).toBe(2);
    });

    it("cuts the chat right after the reply of a version", () => {
        expect(chatUpTo(chat("uauaua"), 2)?.map((m) => m.content)).toEqual(["u0", "a1", "u2", "a3"]);
        expect(chatUpTo(chat("uau"), 1)).toHaveLength(2);
        // Copies start with a reply, and an unanswered question can come before another.
        expect(chatUpTo(chat("auua"), 2)).toHaveLength(4);
        for (const missing of [0, 3, -1, NaN]) expect(chatUpTo(chat("uaua"), missing)).toBeNull();
    });

    it("says what will be deleted", () => {
        expect(versionsAfter(1, 2)).toBe("V2");
        expect(versionsAfter(1, 3)).toBe("V2 and V3");
        expect(versionsAfter(1, 9)).toBe("V2 to V9");
    });

    it("names each version in a word or two", () => {
        const made = (mode?: AgentRunMode): Message => ({ role: "assistant", content: "", ...(mode ? { agentProcess: { mode, steps: [] } } : {}) });
        expect(versionLabel(1, made("generate"))).toBe("First version");
        expect(versionLabel(2, made("fix"))).toBe("Fix");
        expect(versionLabel(3, made("improve"))).toBe("Improvement");
        expect(versionLabel(4, made())).toBe("Change");
    });
});
