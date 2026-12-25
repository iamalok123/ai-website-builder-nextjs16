#!/usr/bin/env node
/**
 * One-time setup: tells Stripe (test mode) to report payments to the live site and saves the
 * signing secret in .env. No secret is printed. Safe to run again.
 *
 *   node scripts/stripe-setup.mjs https://your-site.onrender.com
 *
 * Add --replace to make a new signing secret when the old one is lost.
 */
import "dotenv/config";
import fs from "node:fs";
import Stripe from "stripe";
import { saveEnv } from "./save-env.mjs";

const API_VERSION = "2026-12-16.endive";
const events = JSON.parse(fs.readFileSync(new URL("./stripe-events.json", import.meta.url), "utf8"));

function stop(message) {
    console.error(message);
    process.exit(1);
}

const site = process.argv.slice(2).find((arg) => !arg.startsWith("--"));
const replace = process.argv.includes("--replace");
const key = process.env.STRIPE_SECRET_KEY ?? "";
if (!/^(sk|rk|rkcs)_test_/.test(key)) stop("Put your Stripe test key in .env as STRIPE_SECRET_KEY first. It contains _test_.");
if (!site || !URL.canParse(site) || new URL(site).protocol !== "https:") {
    stop("Add your live address, for example: node scripts/stripe-setup.mjs https://your-site.onrender.com");
}
const url = new URL("/api/webhooks/stripe", site).toString();

try {
    const stripe = new Stripe(key, { apiVersion: API_VERSION, telemetry: false, timeout: 15_000 });
    const { data } = await stripe.webhookEndpoints.list({ limit: 100 });
    const existing = data.find((endpoint) => endpoint.url === url);

    if (existing && !replace) {
        await stripe.webhookEndpoints.update(existing.id, { enabled_events: events, disabled: false });
        console.log(`Already connected: ${url}`);
        if (!process.env.STRIPE_WEBHOOK_SECRET) {
            stop("Its signing secret isn't in .env. Copy it from Webhooks in the Stripe dashboard, or run this again with --replace.");
        }
    } else {
        const created = await stripe.webhookEndpoints.create({ url, enabled_events: events, api_version: API_VERSION });
        saveEnv("STRIPE_WEBHOOK_SECRET", created.secret);
        // Removed only after the new one is saved, so a failure never leaves the site without one.
        if (existing) await stripe.webhookEndpoints.del(existing.id);
        console.log(`Connected: ${url}\nSaved STRIPE_WEBHOOK_SECRET in .env.`);
    }
    console.log("Next: copy STRIPE_SECRET_KEY and STRIPE_WEBHOOK_SECRET from .env to Render.");
} catch (err) {
    stop(`Stripe refused: ${err instanceof Error ? err.message : "unknown error"}`);
}
