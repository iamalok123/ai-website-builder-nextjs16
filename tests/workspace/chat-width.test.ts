import { describe, expect, it } from "vitest";
import { chatWidthFromPointer } from "@/lib/chat-width";

describe("chatWidthFromPointer", () => {
    it("follows the pointer between the limits", () => {
        expect(chatWidthFromPointer(400, 1440)).toBe(400);
        expect(chatWidthFromPointer(200, 1440)).toBe(288);
        expect(chatWidthFromPointer(1300, 1440)).toBe(648);
    });
    it("hides the chat near the left edge", () => {
        expect(chatWidthFromPointer(159, 1440)).toBeNull();
        expect(chatWidthFromPointer(-20, 1440)).toBeNull();
    });
});
