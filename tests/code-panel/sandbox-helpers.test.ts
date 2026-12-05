import { describe, it, expect } from "vitest";
import { resolvePreviewUrl } from "@/hooks/useSandbox";
import { buildFileTree } from "@/components/code-panel/FileExplorer";

describe("Sandbox & CodePanel UI Helpers", () => {
    it("routes private sandboxes via path-based proxyUrl instead of raw query ?url", () => {
        expect(
            resolvePreviewUrl({
                sandboxId: "sb_priv_1",
                previewUrl: "https://3000-sb_priv_1.e2b.app",
                proxyUrl: "/api/sandbox/proxy/sb_priv_1/",
                isPublic: false,
            })
        ).toBe("/api/sandbox/proxy/sb_priv_1/");

        expect(
            resolvePreviewUrl({
                sandboxId: "sb_priv_2",
                previewUrl: "https://3000-sb_priv_2.e2b.app",
                isPublic: false,
            })
        ).toBe("/api/sandbox/proxy/sb_priv_2/");

        expect(
            resolvePreviewUrl({
                sandboxId: "sb_pub_1",
                previewUrl: "https://3000-sb_pub_1.e2b.app",
                isPublic: true,
            })
        ).toBe("https://3000-sb_pub_1.e2b.app");
    });

    it("builds a folder-first alphabetical tree from flat virtual workspace paths", () => {
        const tree = buildFileTree([
            "/package.json",
            "/src/App.jsx",
            "/src/components/Navbar.jsx",
            "/index.html",
        ]);

        expect(tree.map((n) => n.name)).toEqual(["src", "index.html", "package.json"]);
        const srcNode = tree[0];
        expect(srcNode.isFolder).toBe(true);
        expect(srcNode.children?.map((c) => c.name)).toEqual(["components", "App.jsx"]);
        expect(srcNode.children?.[0].children?.[0].path).toBe("/src/components/Navbar.jsx");
    });
});
