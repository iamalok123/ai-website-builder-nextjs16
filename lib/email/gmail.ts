import "server-only";

/** Sends through Gmail's web API. Render's free plan blocks the ports normal email sending needs. */

const TIMEOUT_MS = 10_000;
let cachedToken: { value: string; expiresAt: number } | null = null;

async function accessToken(): Promise<string> {
    if (cachedToken && cachedToken.expiresAt > Date.now() + 60_000) return cachedToken.value;
    const response = await fetch("https://oauth2.googleapis.com/token", {
        method: "POST",
        body: new URLSearchParams({
            client_id: process.env.GMAIL_CLIENT_ID!,
            client_secret: process.env.GMAIL_CLIENT_SECRET!,
            refresh_token: process.env.GMAIL_REFRESH_TOKEN!,
            grant_type: "refresh_token",
        }),
        signal: AbortSignal.timeout(TIMEOUT_MS),
    });
    if (!response.ok) throw new Error(`Google token request failed with ${response.status}`);
    const data = (await response.json()) as { access_token: string; expires_in: number };
    cachedToken = { value: data.access_token, expiresAt: Date.now() + data.expires_in * 1000 };
    return cachedToken.value;
}

const encodeHeader = (value: string) => `=?UTF-8?B?${Buffer.from(value, "utf8").toString("base64")}?=`;
const encodeBody = (value: string) => Buffer.from(value, "utf8").toString("base64").replace(/(.{76})/g, "$1\r\n");

export function buildMimeMessage(input: { from: string; to: string; subject: string; text: string; html: string }): string {
    const address = /^[^\s@<>,;:"()[\]\\]+@[^\s@<>,;:"()[\]\\]+$/;
    // Also keeps line breaks out, so an address can never add its own headers.
    if (!address.test(input.to) || !address.test(input.from)) throw new Error("Invalid email address");
    const boundary = `z_${crypto.randomUUID()}`;
    const part = (type: string, body: string) =>
        [`--${boundary}`, `Content-Type: ${type}; charset=UTF-8`, "Content-Transfer-Encoding: base64", "", encodeBody(body), ""];
    return [
        `From: Zephyre <${input.from}>`,
        `To: ${input.to}`,
        `Subject: ${encodeHeader(input.subject)}`,
        "MIME-Version: 1.0",
        `Content-Type: multipart/alternative; boundary="${boundary}"`,
        "",
        ...part("text/plain", input.text),
        ...part("text/html", input.html),
        `--${boundary}--`,
        "",
    ].join("\r\n");
}

export async function sendWithGmail(message: { to: string; subject: string; text: string; html: string }): Promise<void> {
    const mime = buildMimeMessage({ ...message, from: process.env.GMAIL_SENDER! });
    const response = await fetch("https://gmail.googleapis.com/gmail/v1/users/me/messages/send", {
        method: "POST",
        headers: { Authorization: `Bearer ${await accessToken()}`, "Content-Type": "application/json" },
        body: JSON.stringify({ raw: Buffer.from(mime, "utf8").toString("base64url") }),
        signal: AbortSignal.timeout(TIMEOUT_MS),
    });
    if (response.status === 401) cachedToken = null;
    if (!response.ok) throw new Error(`Gmail refused the message with ${response.status}`);
}
