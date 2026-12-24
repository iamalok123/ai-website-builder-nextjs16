/** Narrowest useful chat, in px. Keep in step with the `clamp()` in WorkspaceClient. */
export const CHAT_MIN_WIDTH = 288;
/** The code panel always keeps more than half of the window. */
export const CHAT_MAX_SHARE = 0.45;
/** Dragging past this point hides the chat. */
export const CHAT_HIDE_BELOW = 160;

export const maxChatWidth = (total: number) => Math.max(CHAT_MIN_WIDTH, Math.round(total * CHAT_MAX_SHARE));

/** Chat width for a pointer position measured from the left edge, or null to hide it. */
export function chatWidthFromPointer(x: number, total: number): number | null {
    if (x < CHAT_HIDE_BELOW) return null;
    return Math.min(maxChatWidth(total), Math.max(CHAT_MIN_WIDTH, Math.round(x)));
}
