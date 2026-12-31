import { describe, expect, it } from "vitest";
import { buildErrorFixPrompt, formatErrorFixDisplay, isDiagnosticPrompt, parseRawError } from "@/lib/error-fixer";
import { AUTO_REPAIR_LABEL, repairWait } from "@/lib/auto-repair";
import { AUTO_FIX_PROMPT_CHARS } from "@/lib/ai-request-schema";

const files = { "/src/App.jsx": { code: "export default function App() { return <main>SECRET_BODY</main>; }" } };
const project = { files, dependencies: { react: "^19.0.0", "framer-motion": "^12.0.0" } };
const compile = parseRawError({ category: "compile", message: "Unexpected token (3:4)", file: "src/App.jsx" });

describe("what counts as a crash", () => {
    it("waits a moment for a page that can't show at all, because it may recover by itself", () => {
        expect(repairWait(compile, project)).toBe(2_500);
        expect(repairWait(parseRawError({ category: "runtime", message: "x is not defined", crash: true }), project)).toBe(2_500);
    });

    it("leaves errors alone that a working page can have", () => {
        expect(repairWait(null, project)).toBeNull();
        expect(repairWait(parseRawError({ category: "runtime", message: "Failed to load asset or script: a.png" }), project)).toBeNull();
        expect(repairWait(parseRawError({ category: "runtime", message: "Failed to fetch" }), project)).toBeNull();
    });

    it("leaves a package alone that is still being installed", () => {
        const missing = (name: string) => parseRawError({ category: "compile", message: `Failed to resolve import "${name}" from "src/App.jsx". Does the file exist?` });
        expect(repairWait(missing("framer-motion"), project)).toBeNull();
        expect(repairWait(missing("framer-motion/client"), project)).toBeNull();
        expect(repairWait(missing("./parts/Missing"), project)).toBe(2_500);
    });

    it("repairs a backend that stopped, after giving it time to start, but not an old line in a log", () => {
        expect(repairWait(parseRawError("server.js crashed on port 3001:\nReferenceError: x"), project)).toBe(9_000);
        expect(repairWait(parseRawError("Python app error on port 3000:\nNameError: x"), project)).toBe(9_000);
        expect(repairWait(parseRawError("Vite build/transform error on port 3000:\nSyntaxError"), project)).toBeNull();
    });

    it("never treats a preview that couldn't start as broken code", () => {
        expect(repairWait(parseRawError("Sandbox limit reached"), project)).toBeNull();
    });
});

describe("the error report", () => {
    it("names the files and leaves their code to the server, which adds the whole project", () => {
        const prompt = buildErrorFixPrompt(compile, project);
        expect(prompt).toContain("/src/App.jsx");
        expect(prompt).not.toContain("SECRET_BODY");
        expect(prompt).not.toMatch(/JSON/);
        expect(isDiagnosticPrompt(prompt)).toBe(true);
    });

    it("keeps the code for Python apps, where the server adds only files that don't parse", () => {
        const prompt = buildErrorFixPrompt("NameError", { files: { "/main.py": { code: "print(PY_BODY)" } }, dependencies: {} });
        expect(prompt).toContain("PY_BODY");
        expect(prompt).toContain("JSON");
    });

    it("stays small however long the error is", () => {
        const long = "x".repeat(200_000);
        const prompt = buildErrorFixPrompt({ category: "compile", message: long, stack: long, codeFrame: long }, project);
        expect(prompt.length).toBeLessThan(AUTO_FIX_PROMPT_CHARS);
    });

    it("fits the chat however long the error is", () => {
        const error = { category: "compile", message: "y".repeat(100_000), file: `${"z".repeat(50_000)}.jsx` };
        expect(formatErrorFixDisplay(error).length).toBeLessThan(1_000);
        expect(buildErrorFixPrompt(error, project).length).toBeLessThan(AUTO_FIX_PROMPT_CHARS);
    });

    it("has a label that says it was free and automatic", () => {
        expect(AUTO_REPAIR_LABEL).toMatch(/free/i);
    });
});
