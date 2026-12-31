import type { Message } from "@/types/workspace";

/**
 * V1, V2, V3 in the chat. A reply is only stored together with a finished build, so the first reply is V1,
 * the second V2, and so on. Failed and stopped builds leave no reply and therefore no version.
 */
export const countVersions = (messages: Pick<Message, "role">[]): number =>
    messages.reduce((count, message) => count + (message.role === "assistant" ? 1 : 0), 0);

/** The chat up to and including the reply of version `number`, or null when there is no such version. */
export function chatUpTo<T extends Pick<Message, "role">>(messages: T[], number: number): T[] | null {
    let count = 0;
    const end = messages.findIndex((message) => message.role === "assistant" && ++count === number);
    return end < 0 ? null : messages.slice(0, end + 1);
}

/** What kind of change a version was, in a word or two. */
export function versionLabel(number: number, message: Message): string {
    if (number === 1) return "First version";
    const mode = message.agentProcess?.mode;
    return mode === "fix" ? "Fix" : mode === "improve" ? "Improvement" : "Change";
}

/** "V3", "V2 and V3" or "V2 to V5": the versions after `number`. */
export function versionsAfter(number: number, latest: number): string {
    const first = `V${number + 1}`;
    if (latest <= number + 1) return first;
    return latest === number + 2 ? `${first} and V${latest}` : `${first} to V${latest}`;
}
