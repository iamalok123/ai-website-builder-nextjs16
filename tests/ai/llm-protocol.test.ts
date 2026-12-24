import { describe, it, expect } from "vitest";
import {
    applyProtocolChanges,
    createTaggedStreamParser,
    looksLikeTaggedOutput,
    parseDepsBlock,
    parseEditBlock,
    parseTaggedOutput,
} from "@/lib/llm-protocol";
import { applyPatch } from "@/lib/ai-json-parser";

const FULL = `<title>Bloom Florist</title>
<deps>
recharts@^2.15.0
@radix-ui/react-popover@^1.1.0
</deps>
<file path="/src/App.jsx">
import { Button } from "@/components/ui/button";

export default function App() {
  const label = "Say \\"hi\\"";
  return <Button>{label}</Button>;
}
</file>
<file path="src/data/seed.json">
{ "products": [{ "id": "p1", "name": "Rose" }] }
</file>
<summary>
Built a florist storefront with a product grid.
</summary>`;

describe("tagged protocol parser", () => {
    it("parses title, deps, files and summary with raw (unescaped) code", () => {
        const r = parseTaggedOutput(FULL);
        expect(r.title).toBe("Bloom Florist");
        expect(r.dependencies).toEqual({ recharts: "^2.15.0", "@radix-ui/react-popover": "^1.1.0" });
        expect(r.files["/src/App.jsx"]!.code).toContain('const label = "Say \\"hi\\"";');
        expect(r.files["/src/App.jsx"]!.code!.endsWith("\n")).toBe(true);
        expect(r.files["/src/data/seed.json"]!.code).toContain('"products"');
        expect(r.assistantMessage).toBe("Built a florist storefront with a product grid.");
        expect(r.complete).toBe(true);
        expect(r.truncatedPath).toBeUndefined();
    });

    it("detects tagged vs JSON output", () => {
        expect(looksLikeTaggedOutput(FULL)).toBe(true);
        expect(looksLikeTaggedOutput('{"files":{}}')).toBe(false);
    });

    it("does not end a file at a mid-line mention of </file>", () => {
        const text = `<file path="/src/a.js">\nconst s = "</file>";\nexport default s;\n</file>`;
        expect(parseTaggedOutput(text).files["/src/a.js"]!.code).toBe('const s = "</file>";\nexport default s;\n');
    });

    it("strips code fences around file bodies and around the whole answer", () => {
        const text = "```xml\n<file path=\"/src/b.jsx\">\n```jsx\nexport const B = 1;\n```\n</file>\n```";
        expect(parseTaggedOutput(text).files["/src/b.jsx"]!.code).toBe("export const B = 1;\n");
    });

    it("reports a truncated final file and keeps completed ones", () => {
        const text = `<file path="/src/a.js">\nexport const a = 1;\n</file>\n<file path="/src/App.jsx">\nexport default function App() {\n  return (`;
        const r = parseTaggedOutput(text);
        expect(Object.keys(r.files)).toEqual(["/src/a.js"]);
        expect(r.truncatedPath).toBe("/src/App.jsx");
        expect(r.complete).toBe(false);
    });

    it("parses multiple SEARCH/REPLACE patches and flags malformed edits", () => {
        const ok = parseEditBlock(
            ["<<<<<<< SEARCH", "a", "=======", "b", ">>>>>>> REPLACE", "<<<<<<< SEARCH", "c", "=======", "d", ">>>>>>> REPLACE"].join("\n")
        );
        expect(ok).toEqual({ patches: [{ search: "a", replace: "b" }, { search: "c", replace: "d" }], malformed: false });
        expect(parseEditBlock("<<<<<<< SEARCH\na\n=======\nb").malformed).toBe(true);
    });

    it("parses deps lines including scoped packages and bare names", () => {
        expect(parseDepsBlock("- date-fns@^4.1.0\n@tanstack/react-table@8\nzustand\n# comment")).toEqual({
            "date-fns": "^4.1.0",
            "@tanstack/react-table": "8",
            zustand: "latest",
        });
    });

    it("parses delete tags", () => {
        expect(parseTaggedOutput('<delete path="/src/Old.jsx" />\n<summary>x</summary>').deletes).toEqual(["/src/Old.jsx"]);
    });
});

describe("streaming parser", () => {
    it("emits each block exactly once, as soon as its closing tag arrives", () => {
        const parser = createTaggedStreamParser();
        const seen: string[] = [];
        for (let i = 1; i <= FULL.length; i += 7) {
            for (const b of parser.push(FULL.slice(0, i))) seen.push(b.kind === "file" ? `file:${b.path}` : b.kind);
        }
        for (const b of parser.push(FULL)) seen.push(b.kind === "file" ? `file:${b.path}` : b.kind);
        expect(seen).toEqual(["title", "deps", "file:/src/App.jsx", "file:/src/data/seed.json", "summary"]);
    });
});

describe("applyProtocolChanges", () => {
    const existing = {
        "/src/App.jsx": { code: "export default function App() {\n  return <h1>Hello</h1>;\n}\n" },
        "/src/Old.jsx": { code: "x" },
    };

    it("applies edits, writes files, deletes allowed files and reports failed edits", () => {
        const parsed = parseTaggedOutput(
            [
                '<edit path="/src/App.jsx">',
                "<<<<<<< SEARCH",
                "  return <h1>Hello</h1>;",
                "=======",
                "  return <h1>Hello world</h1>;",
                ">>>>>>> REPLACE",
                "<<<<<<< SEARCH",
                "  this line does not exist",
                "=======",
                "  nope",
                ">>>>>>> REPLACE",
                "</edit>",
                '<edit path="/src/Missing.jsx">',
                "<<<<<<< SEARCH",
                "a",
                "=======",
                "b",
                ">>>>>>> REPLACE",
                "</edit>",
                '<file path="/src/New.jsx">',
                "export const N = 1;",
                "</file>",
                '<delete path="/src/Old.jsx" />',
                '<delete path="/src/App.jsx" />',
            ].join("\n")
        );
        const r = applyProtocolChanges(existing, parsed, applyPatch);
        expect(r.files["/src/App.jsx"].code).toContain("Hello world");
        expect(r.files["/src/New.jsx"].code).toBe("export const N = 1;\n");
        expect(r.files["/src/Old.jsx"]).toBeUndefined();
        expect(r.deletedPaths).toEqual(["/src/Old.jsx"]);
        expect(r.failedEdits).toEqual([
            { path: "/src/App.jsx", search: "  this line does not exist", replace: "  nope", reason: "no_match" },
            { path: "/src/Missing.jsx", search: "a", replace: "b", reason: "file_missing" },
        ]);
        expect(r.changedPaths.sort()).toEqual(["/src/App.jsx", "/src/New.jsx"]);
    });
});
