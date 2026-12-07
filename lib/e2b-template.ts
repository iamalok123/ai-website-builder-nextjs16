import { Template } from "e2b";
import { buildZephyreTemplateDefinition } from "@/lib/e2b-template-core.mjs";

export const ZEPHYRE_TEMPLATE_NAME = (process.env.E2B_TEMPLATE_ID || "zephyre-web-v1").trim();

/**
 * Defines the pre-warmed E2B template on `e2bdev/base` upgraded to Node 22 LTS with
 * React 19, Vite, Tailwind CSS v4 (@tailwindcss/vite), Radix/Motion UI primitives,
 * Express, Python FastAPI/Uvicorn, and headless Chromium/Playwright for live Visual Audits.
 */
export function buildZephyreE2bTemplate() {
    return buildZephyreTemplateDefinition(Template);
}
