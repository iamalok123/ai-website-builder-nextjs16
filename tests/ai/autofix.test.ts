import { describe, it, expect } from "vitest";
import {
    collectBareImports,
    fixLocalImportPaths,
    fixLucideImports,
    fixReactImports,
    resolveLucideIcon,
    resolveWorkspaceImport,
    runAutofixers,
} from "@/lib/autofix";

describe("lucide icon fixer", () => {
    it("keeps valid icons and remaps removed brand icons via aliases", () => {
        const code = `import { Search, Github, Instagram as Insta } from "lucide-react";\nexport const A = () => <Github />;`;
        const r = fixLucideImports(code);
        expect(r.code).toContain('import { Search, Code2 as Github, Camera as Insta } from "lucide-react";');
        expect(r.code).toContain("<Github />");
        expect(r.renamed).toEqual([["Github", "Code2"], ["Instagram", "Camera"]]);
    });

    it("maps near-miss names and Icon suffixes, falls back to Circle", () => {
        expect(resolveLucideIcon("Search")).toBeNull();
        expect(resolveLucideIcon("SearchIcon")).toBeNull(); // valid alias export
        expect(resolveLucideIcon("ShopingCart")).toBe("ShoppingCart");
        expect(resolveLucideIcon("TotallyMadeUpGlyphThing")).toBe("Circle");
    });

    it("leaves files without lucide imports untouched", () => {
        const code = `import x from "y";`;
        expect(fixLucideImports(code)).toEqual({ code, renamed: [] });
    });
});

describe("react import fixer", () => {
    it("adds missing hooks to an existing default import", () => {
        const code = `import React from "react";\nexport default function A() { const [a] = useState(0); useEffect(() => {}, []); return <div>{a}</div>; }`;
        const r = fixReactImports(code);
        expect(r.added).toEqual(["useState", "useEffect"]);
        expect(r.code).toContain('import React, { useState, useEffect } from "react";');
    });

    it("merges into an existing named import and handles JSX components like Fragment", () => {
        const code = `import { useState } from 'react';\nexport default () => { const r = useRef(); return <Fragment>{r.current}</Fragment>; }`;
        const r = fixReactImports(code);
        expect(r.code).toContain('import { useState, useRef, Fragment } from "react";');
    });

    it("adds a new import when none exists and ignores React.useState and local declarations", () => {
        expect(fixReactImports("const x = React.useState(1);").added).toEqual([]);
        expect(fixReactImports("function useState(){}\nuseState();").added).toEqual([]);
        expect(fixReactImports("export default () => { useMemo(() => 1, []); }").code.startsWith('import { useMemo } from "react";')).toBe(true);
    });
});

describe("import path fixer", () => {
    const files = new Set(["/src/App.jsx", "/src/components/Header.jsx", "/src/data/seed.json", "/src/index.css"]);

    it("resolves relative and alias imports with or without extensions", () => {
        expect(resolveWorkspaceImport("/src/App.jsx", "./components/Header", files)).toBe("/src/components/Header.jsx");
        expect(resolveWorkspaceImport("/src/components/Header.jsx", "@/data/seed.json", files)).toBe("/src/data/seed.json");
        expect(resolveWorkspaceImport("/src/App.jsx", "react", files)).toBeNull();
    });

    it("rewrites a broken local import when one file uniquely matches by name", () => {
        const r = fixLocalImportPaths("/src/App.jsx", `import Header from "./header";\nimport x from "./nope";`, files);
        expect(r.code).toContain('import Header from "@/components/Header";');
        expect(r.code).toContain('import x from "./nope";');
        expect(r.fixed).toEqual([["./header", "@/components/Header"]]);
    });
});

describe("bare import collection and runAutofixers", () => {
    it("collects package names, skipping builtins, aliases and relative paths", () => {
        const pkgs = collectBareImports({
            "/src/App.jsx": { code: `import { motion } from "motion/react";\nimport x from "@tanstack/react-query/devtools";\nimport y from "./y";\nimport z from "@/z";` },
            "/server.js": { code: `import fs from "node:fs";\nimport path from "path";\nimport express from "express";` },
            "/src/index.css": { code: `@import "tailwindcss";` },
        });
        expect([...pkgs].sort()).toEqual(["@tanstack/react-query", "express", "motion"]);
    });

    it("applies all fixers and reports each change", () => {
        const r = runAutofixers({
            "/src/App.jsx": { code: `import { Twitter } from "lucide-react";\nimport Header from "./Header";\nexport default function App() { const [o] = useState(false); return <Header icon={<Twitter />} />; }` },
            "/src/components/Header.jsx": { code: `export default function Header() { return null; }` },
            "/server.js": { code: `const x = useState;` },
        });
        expect(r.files["/src/App.jsx"].code).toContain("AtSign as Twitter");
        expect(r.files["/src/App.jsx"].code).toContain('from "@/components/Header"');
        expect(r.files["/src/App.jsx"].code).toContain('import { useState } from "react";');
        expect(r.files["/server.js"].code).toBe("const x = useState;");
        expect(r.changes.map((c) => c.fix).sort()).toEqual(["import-path", "lucide-icon", "react-import"]);
    });
});
