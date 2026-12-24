#!/usr/bin/env node
// Regenerates lib/data/lucide-icon-names.json from the installed lucide-react
// typings. Run after upgrading lucide-react: node scripts/generate-lucide-icons.mjs
import fs from "node:fs";
import path from "node:path";
import { createRequire } from "node:module";

const require = createRequire(import.meta.url);
const pkgDir = path.dirname(require.resolve("lucide-react/package.json"));
const dts = fs.readFileSync(path.join(pkgDir, "dist", "lucide-react.d.ts"), "utf8");
const version = JSON.parse(fs.readFileSync(path.join(pkgDir, "package.json"), "utf8")).version;

const names = new Set();
for (const block of dts.matchAll(/export\s*\{([^}]*)\}/g)) {
    for (const raw of block[1].split(",")) {
        const parts = raw.trim().split(/\s+as\s+/);
        const exported = (parts[1] ?? parts[0]).trim();
        if (/^[A-Z][A-Za-z0-9]*$/.test(exported) && !exported.startsWith("Lucide")) {
            names.add(exported);
        }
    }
}

const out = path.join(process.cwd(), "lib", "data", "lucide-icon-names.json");
fs.writeFileSync(out, JSON.stringify({ version, names: [...names].sort() }) + "\n");
console.log(`Wrote ${names.size} lucide icon export names (lucide-react ${version}) to ${out}`);
