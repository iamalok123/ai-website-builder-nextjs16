import { describe, expect, it } from "vitest";
import { runAutofixers } from "@/lib/autofix";
import { findUndeclaredNames, fixMissingImports } from "@/lib/missing-imports";
import { STARTER_KIT_FILES } from "@/lib/starter-kit";

const kit = Object.fromEntries(Object.entries(STARTER_KIT_FILES).map(([path, code]) => [path, { code }]));

describe("missing imports", () => {
    it("adds project components, kit parts and icons", () => {
        const files = { ...kit, "/src/components/Hero.jsx": { code: "export default function Hero() { return null; }" } };
        const code = `export default function Home() {\n  return <main onClick={() => toast.success("Saved")}><Hero /><Link to="/a">A</Link><Clock /></main>;\n}`;
        const result = fixMissingImports("/src/pages/Home.jsx", code, files);
        expect(result.added.sort()).toEqual(["Clock", "Hero", "Link", "toast"]);
        expect(result.code).toContain('import Hero from "../components/Hero.jsx";');
        expect(result.code).toContain('import { Link } from "../lib/router.jsx";');
        expect(result.code).toContain('import { Clock } from "lucide-react";');
        expect(findUndeclaredNames(result.code)).toEqual([]);
    });

    it("leaves names alone that are declared in any way", () => {
        const code = `import * as Tabs from "x";\nimport { A as Card } from "y";\nconst { Icon, ...rest } = config;\nconst Row = () => null;\nfunction List({ as: Tag = "ul", items }) { return <Tag>{items.map(({ Glyph }) => <Glyph key={1} />)}</Tag>; }\nexport default () => <><Tabs.Root /><Card /><Icon /><Row /><List {...rest} /></>;`;
        expect(findUndeclaredNames(code)).toEqual([]);
    });

    it("reports what it cannot place and skips the kit itself", () => {
        expect(fixMissingImports("/src/App.jsx", "export default () => <MysteryPanel />;", kit).unresolved).toEqual(["MysteryPanel"]);
        expect(runAutofixers(kit).changes).toEqual([]);
    });
});
