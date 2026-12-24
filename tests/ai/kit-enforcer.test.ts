import { describe, it, expect } from "vitest";
import { jsxOpeningTags, parseJsxAttributes, restoreStarterKitFiles } from "@/lib/kit-enforcer";
import { STARTER_KIT_FILES } from "@/lib/starter-kit";

const custom = (code: string) => ({ code: `// model-written\n${code}` });

describe("JSX scanning", () => {
    it("reads attributes across arrow functions and nested braces", () => {
        const tags = jsxOpeningTags(`<Button onClick={() => set(a > b)} variant="ghost" {...rest}>x</Button><Button size="sm"/>`, "Button");
        expect(tags).toHaveLength(2);
        const first = parseJsxAttributes(tags[0]);
        expect([...first.names.keys()]).toEqual(["onClick", "variant"]);
        expect(first.names.get("variant")).toBe("ghost");
        expect(first.spread).toBe(true);
        expect(parseJsxAttributes(tags[1]).names.get("size")).toBe("sm");
    });

    it("does not match longer component names", () => {
        expect(jsxOpeningTags("<ButtonGroup a='1'/>", "Button")).toEqual([]);
    });
});

describe("restoreStarterKitFiles", () => {
    it("restores compatible kit files and keeps incompatible ones", () => {
        const files = {
            "/src/components/ui/button.jsx": custom("export function Button(p){return <button {...p}/>} export default Button;"),
            "/src/components/ui/dialog.jsx": custom("export function Dialog(){} export function DialogContent(){}"),
            "/src/lib/api.js": custom("export const api = { list(){}, create(){} };"),
            "/src/components/ui/badge.jsx": custom("export function Badge(){}"),
            "/src/App.jsx": {
                code: [
                    'import { Button } from "./components/ui/button.jsx";',
                    'import { Dialog, DialogContent } from "@/components/ui/dialog";',
                    'import { api } from "./lib/api";',
                    'import { Badge } from "@/components/ui/badge";',
                    "export default function App() {",
                    "  api.list('tasks'); api.create('tasks', {});",
                    '  return <><Button variant="primary" onClick={() => 1}>Go</Button>',
                    '  <Dialog open={true} onOpenChange={() => {}}><DialogContent onClose={() => {}}>x</DialogContent></Dialog>',
                    '  <Badge variant="neon">x</Badge></>;',
                    "}",
                ].join("\n"),
            },
        };
        const r = restoreStarterKitFiles(files);
        expect(r.restored.sort()).toEqual(["/src/components/ui/button.jsx", "/src/lib/api.js"]);
        expect(r.kept.sort()).toEqual(["/src/components/ui/badge.jsx", "/src/components/ui/dialog.jsx"]);
        expect(r.files["/src/components/ui/button.jsx"].code).toBe(STARTER_KIT_FILES["/src/components/ui/button.jsx"]);
        expect(r.files["/src/components/ui/dialog.jsx"].code).toContain("model-written");
    });

    it("keeps api.js when callers use methods the kit lacks, and ignores untouched kit files", () => {
        const files = {
            "/src/lib/api.js": custom("export const api = { getAll(){} };"),
            "/src/lib/utils.js": { code: STARTER_KIT_FILES["/src/lib/utils.js"] },
            "/src/App.jsx": { code: 'import { api } from "@/lib/api";\napi.getAll("x");' },
        };
        const r = restoreStarterKitFiles(files);
        expect(r.restored).toEqual([]);
        expect(r.kept).toEqual(["/src/lib/api.js"]);
    });
});
