#!/usr/bin/env node
/**
 * One-time setup: asks Google for permission to send email from your Gmail account and saves
 * the token in .env. The token is never printed.
 *
 * Before running: put GMAIL_CLIENT_ID and GMAIL_CLIENT_SECRET in .env, and add
 * http://localhost:5555/callback to the OAuth client's redirect addresses.
 */
import "dotenv/config";
import { createHash, randomBytes } from "node:crypto";
import fs from "node:fs";
import http from "node:http";

const { GMAIL_CLIENT_ID: clientId, GMAIL_CLIENT_SECRET: clientSecret } = process.env;
if (!clientId || !clientSecret) {
    console.error("Put GMAIL_CLIENT_ID and GMAIL_CLIENT_SECRET in .env first.");
    process.exit(1);
}

const redirectUri = "http://localhost:5555/callback";
const state = randomBytes(24).toString("base64url");
const verifier = randomBytes(48).toString("base64url");

function save(token) {
    const line = `GMAIL_REFRESH_TOKEN=${token}`;
    const current = fs.readFileSync(".env", "utf8");
    const next = /^GMAIL_REFRESH_TOKEN=.*$/m.test(current)
        ? current.replace(/^GMAIL_REFRESH_TOKEN=.*$/m, () => line)
        : `${current.replace(/\n*$/, "\n")}${line}\n`;
    fs.writeFileSync(".env", next);
}

const server = http.createServer(async (req, res) => {
    const url = new URL(req.url, redirectUri);
    if (url.pathname !== "/callback") return res.writeHead(404).end();
    const finish = (ok, message) => {
        res.writeHead(ok ? 200 : 400, { "Content-Type": "text/plain; charset=utf-8" }).end(message);
        console.log(message);
        server.close();
        process.exitCode = ok ? 0 : 1;
    };
    if (url.searchParams.get("state") !== state) return finish(false, "This answer doesn't belong to this run. Start again.");
    const code = url.searchParams.get("code");
    if (!code) return finish(false, "Permission wasn't given. Nothing was changed.");
    try {
        const response = await fetch("https://oauth2.googleapis.com/token", {
            method: "POST",
            body: new URLSearchParams({
                code,
                client_id: clientId,
                client_secret: clientSecret,
                redirect_uri: redirectUri,
                grant_type: "authorization_code",
                code_verifier: verifier,
            }),
        });
        const data = await response.json();
        if (!data.refresh_token) return finish(false, `Google didn't return a token (${data.error ?? response.status}).`);
        save(data.refresh_token);
        finish(true, "Saved GMAIL_REFRESH_TOKEN in .env. You can close this page.");
    } catch {
        finish(false, "Couldn't reach Google. Try again.");
    }
});

server.listen(5555, "127.0.0.1", () => {
    const link = new URL("https://accounts.google.com/o/oauth2/v2/auth");
    link.search = new URLSearchParams({
        client_id: clientId,
        redirect_uri: redirectUri,
        response_type: "code",
        scope: "https://www.googleapis.com/auth/gmail.send",
        access_type: "offline",
        prompt: "consent",
        state,
        code_challenge: createHash("sha256").update(verifier).digest("base64url"),
        code_challenge_method: "S256",
    }).toString();
    console.log(`Open this link in your browser and choose the account that should send:\n\n${link}\n`);
});
