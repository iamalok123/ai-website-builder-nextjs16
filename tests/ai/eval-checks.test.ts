import { describe, it, expect } from "vitest";
import { runDeterministicChecks, scoreChecks } from "@/evals/checks";
import { STARTER_KIT_FILES } from "@/lib/starter-kit";

describe("eval deterministic checks", () => {
    it("passes a well-formed tagged-protocol project", () => {
        const files: Record<string, { code: string }> = {};
        for (const [p, code] of Object.entries(STARTER_KIT_FILES)) files[p] = { code };
        files["/src/index.css"] = {
            code: `@import "tailwindcss";\n:root { --background: #fff; }\n.dark { --background: #000; }\n@theme inline { --color-background: var(--background); }`,
        };
        files["/src/data/seed.json"] = { code: JSON.stringify({ tasks: [{ id: "1", priority: "high" }] }) };
        const rows = Array.from({ length: 150 }, (_, i) => `      <li key="${i}" className="sm:p-2 md:p-4">priority {${i}}</li>`).join("\n");
        files["/src/App.jsx"] = {
            code: `import { useEffect, useState } from "react";\nimport { api } from "@/lib/api";\nimport { ThemeToggle } from "@/components/ui/theme-toggle";\nexport default function App() {\n  const [tasks, setTasks] = useState([]);\n  useEffect(() => { api.list("tasks").then(setTasks); }, []);\n  return (\n    <ul>\n      <ThemeToggle />\n${rows}\n    </ul>\n  );\n}\n`,
        };
        const results = runDeterministicChecks(files, { expectsData: true, mustMention: ["priority"] });
        const failed = results.filter((r) => !r.pass);
        expect(failed).toEqual([]);
        expect(scoreChecks(results)).toBe(100);
    });

    it("flags a stub app without tokens or data", () => {
        const results = runDeterministicChecks(
            { "/src/App.jsx": { code: "export default function App(){return <div/>}" } },
            { expectsData: true, mustMention: ["cart"] }
        );
        expect(results.find((r) => r.id === "app_present")?.pass).toBe(false);
        expect(results.find((r) => r.id === "seed_data")?.pass).toBe(false);
        expect(scoreChecks(results)).toBeLessThan(40);
    });
});
