#!/usr/bin/env node
import "dotenv/config";
import { Template, defaultBuildLogger } from "e2b";
import { buildZephyreTemplateDefinition } from "../lib/e2b-template-core.mjs";

async function main() {
    const apiKey =
        process.env.E2B_SANDBOX_API_KEY?.trim() || process.env.E2B_API_KEY?.trim();
    if (!apiKey) {
        console.error("Missing E2B_SANDBOX_API_KEY in environment.");
        process.exit(1);
    }

    const templateName =
        process.env.E2B_TEMPLATE_NAME?.trim() ||
        process.env.E2B_TEMPLATE_ID?.trim() ||
        "zephyre-web-v1";

    const template = buildZephyreTemplateDefinition(Template);

    console.log(`Building E2B template "${templateName}"...`);
    const info = await Template.build(template, templateName, {
        apiKey,
        cpuCount: 2,
        memoryMB: 1024,
        onBuildLogs: defaultBuildLogger(),
    });

    console.log("\nTemplate built successfully!");
    console.log(`Set E2B_TEMPLATE_ID=${info.templateId || templateName} in your environment.`);
}

main().catch((err) => {
    console.error("Template build failed:", err);
    process.exit(1);
});
