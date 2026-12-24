import { beforeEach } from "vitest";
import { resetModelCooldowns } from "@/lib/gemini-quota";
import { clearTavilyCache } from "@/lib/tavily";

// Model cooldowns and the research cache live in module memory; isolate every test.
beforeEach(() => {
    resetModelCooldowns();
    clearTavilyCache();
});
