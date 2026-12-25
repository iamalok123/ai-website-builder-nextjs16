import "server-only";
import { sendWithGmail } from "@/lib/email/gmail";
import { renderEmail, type EmailMessage } from "@/lib/email/templates";
import { appendFile } from "node:fs/promises";

const HOUR_MS = 60 * 60 * 1000;
/** Gmail allows 500 messages a day. These stop one person from using them up or flooding an inbox. */
const PER_ADDRESS_PER_HOUR = 5;
const TOTAL_PER_HOUR = 60;
/** The rest is kept for password resets, so a wave of sign-ups can't lock people out. */
const SIGN_UP_MAIL_PER_HOUR = 45;
const sentAt = new Map<string, number[]>();

function takeSlot(key: string, limit: number, now: number): boolean {
    const recent = (sentAt.get(key) ?? []).filter((t) => t > now - HOUR_MS);
    if (recent.length >= limit) return false;
    sentAt.set(key, [...recent, now]);
    return true;
}

async function deliver(message: EmailMessage): Promise<void> {
    if (process.env.EMAIL_PROVIDER === "gmail") {
        return sendWithGmail({ to: message.to, ...renderEmail(message) });
    }
    if (process.env.EMAIL_PROVIDER === "console" && !process.env.RENDER) {
        // Local work and browser tests only. Render sets RENDER, so links can't end up in live logs.
        const file = process.env.EMAIL_CONSOLE_FILE;
        const line = JSON.stringify(message);
        if (file) await appendFile(file, `${line}\n`);
        else console.info(`[email] ${line}`);
        return;
    }
    throw new Error("Email is not set up");
}

/** Never throws. A failure is logged without the address or the link. */
export async function sendEmail(message: EmailMessage): Promise<boolean> {
    const now = Date.now();
    if (sentAt.size > 2_000) sentAt.clear();
    if (
        !takeSlot(message.to.toLowerCase(), PER_ADDRESS_PER_HOUR, now) ||
        (message.kind !== "reset-password" && !takeSlot("*sign-up", SIGN_UP_MAIL_PER_HOUR, now)) ||
        !takeSlot("*", TOTAL_PER_HOUR, now)
    ) {
        console.warn(`[email] Limit reached, ${message.kind} not sent.`);
        return false;
    }
    for (let attempt = 1; attempt <= 2; attempt++) {
        try {
            await deliver(message);
            return true;
        } catch (err) {
            const reason = err instanceof Error ? err.message : "unknown error";
            console.error(`[email] ${message.kind} attempt ${attempt} failed: ${reason}`);
        }
    }
    return false;
}
