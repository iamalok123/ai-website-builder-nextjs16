import { describe, expect, it } from "vitest";
import { fontsHref, fitSiteFonts, SITE_FONTS } from "@/lib/site-fonts";

const site = (css: string, link = "", jsx = "") => ({
    "/index.html": { code: `<html><head>${link}</head><body></body></html>` },
    "/src/index.css": { code: css },
    "/src/App.jsx": { code: jsx },
});
const link = (query: string) => `<link rel="stylesheet" href="https://fonts.googleapis.com/css2?${query}&display=swap" />`;
const theme = (display: string, body: string) => `@theme inline { --font-display: ${display}; --font-sans: ${body}; }`;
const linked = (html: string) => [...html.matchAll(/family=([^:&"]+)/g)].map((m) => decodeURIComponent(m[1]).replace(/\+/g, " "));

describe("fonts of a new site", () => {
    it("offers a small set of calm fonts", () => {
        expect(SITE_FONTS.length).toBeGreaterThanOrEqual(10);
        expect(SITE_FONTS.length).toBeLessThanOrEqual(15);
    });

    it("keeps approved fonts and loads exactly those, once, with all weights", () => {
        const out = fitSiteFonts(site(theme('"Manrope", sans-serif', '"Inter", sans-serif'), link("family=Manrope:wght@700&family=Lobster")), {});
        const html = out["/index.html"].code;
        expect(out["/src/index.css"].code).toContain('"Manrope"');
        expect(linked(html)).toEqual(["Manrope", "Inter"]);
        expect(html).toContain("Manrope:wght@400..700");
        expect(html.match(/rel="stylesheet"/g)).toHaveLength(1);
        expect(html).toContain('rel="preconnect"');
    });

    it("swaps cursive and decorative fonts wherever they are set", () => {
        const out = fitSiteFonts(
            site(
                `${theme('"Playfair Display", Georgia, serif', "'Pacifico', cursive")} .x { font-family: "Bebas Neue", sans-serif; }`,
                link("family=Playfair+Display:ital,wght@0,700;1,700&family=Pacifico"),
                `<h1 className="font-['Dancing_Script'] text-xl" style={{ fontFamily: "'Lobster', cursive" }}>Hi</h1>`
            ),
            {}
        );
        const all = Object.values(out).map((f) => f.code).join("\n");
        expect(all).not.toMatch(/Playfair|Pacifico|Bebas|Dancing|Lobster|cursive/);
        expect(out["/src/index.css"].code).toContain('--font-display: "Newsreader", Georgia');
        expect(out["/src/index.css"].code).toContain('--font-sans: "Inter", system-ui');
        expect(out["/src/App.jsx"].code).toContain("font-['Inter_Tight'] text-xl");
        expect(linked(out["/index.html"].code).sort()).toEqual(["Inter", "Inter Tight", "Newsreader"]);
    });

    it("moves a stylesheet import into the page", () => {
        const css = `@import url("https://fonts.googleapis.com/css2?family=Outfit:wght@400&display=swap");\n${theme('"Outfit"', '"Outfit"')}`;
        const out = fitSiteFonts(site(css), {});
        expect(out["/src/index.css"].code).not.toContain("googleapis");
        expect(linked(out["/index.html"].code)).toEqual(["Outfit"]);
    });

    it("uses a font or a kind of lettering that the person asked for", () => {
        const files = site(theme('"Pacifico", cursive', '"Inter"'));
        for (const request of ["A bakery with the pacifico font", "Wedding page with handwritten lettering", "use a cursive font", "Una web de bodas con letra cursiva", "Hochzeitsseite in Handschrift"]) {
            const out = fitSiteFonts(files, { request });
            expect(out["/src/index.css"].code).toContain("Pacifico");
            expect(out["/index.html"].code).toContain("family=Pacifico");
        }
    });

    it("never lets a font that Google doesn't have take the others down", () => {
        const out = fitSiteFonts(site(theme('"Helvetica Now"', '"Inter"')), { request: "Use Helvetica Now" });
        const links = [...out["/index.html"].code.matchAll(/href="([^"]*css2[^"]*)"/g)].map((m) => m[1]);
        expect(links.find((l) => l.includes("Inter"))).not.toContain("Helvetica");
    });

    it("leaves system fonts, variables and other scripts alone", () => {
        const css = `:root { --font-sans: system-ui, sans-serif; --font-mono: var(--x); --font-hindi: "Noto Sans Devanagari", sans-serif; } a { font-family: inherit; }`;
        const out = fitSiteFonts(site(css), {});
        expect(out["/src/index.css"].code).toBe(css);
        expect(linked(out["/index.html"].code)).toEqual(["Noto Sans Devanagari"]);
    });

    it("stays fast on code made to slow it down", () => {
        const nasty = [
            "font-family:".repeat(30_000),
            `font-['${"a_".repeat(150_000)}`,
            `@font-face{${"font-family ".repeat(30_000)}`,
            `<link ${"fonts.googleapis.com ".repeat(20_000)}`,
            `@import url("https://fonts.googleapis.com${"a".repeat(300_000)}`,
            `--font-x:${" ".repeat(300_000)}`,
        ];
        const files = Object.fromEntries(nasty.flatMap((code, i) => [[`/src/${i}.css`, { code }], [`/src/${i}.jsx`, { code }]]));
        const started = performance.now();
        fitSiteFonts({ ...files, "/index.html": { code: nasty.join("\n") } }, { request: "a ".repeat(40_000) });
        expect(performance.now() - started).toBeLessThan(1_500);
    });

    it.each(["x ".repeat(20_000), `a cursive font ${"x ".repeat(20_000)}`])("copes with a site that names thousands of fonts", (request) => {
        const letters = (i: number) => [...String(i)].map((digit) => String.fromCharCode(97 + Number(digit))).join("");
        const code = Array.from({ length: 10_000 }, (_, i) => `.a${i}{font-family:"Foo${letters(i)}",serif}`).join("\n");
        const started = performance.now();
        const fitted = fitSiteFonts({ "/index.html": { code: "<head></head>" }, "/src/index.css": { code } }, { request });
        expect(performance.now() - started).toBeLessThan(400);
        expect(fitted["/index.html"].code.length).toBeLessThan(5_000);
    });

    it("is stable when it runs twice", () => {
        const once = fitSiteFonts(site(theme('"Syne"', '"Figtree"')), {});
        expect(fitSiteFonts(once, {})).toEqual(once);
    });
});

describe("fonts of a change to an existing site", () => {
    const before = site(theme('"Playfair Display", serif', '"Inter"'), link("family=Playfair+Display:wght@700&family=Inter"));

    it("keeps what the site already uses, to the letter", () => {
        expect(fitSiteFonts(before, { before })).toEqual(before);
    });

    it("loads a font that the change brought without loading it", () => {
        const after = { ...before, "/src/index.css": { code: theme('"Outfit"', '"Inter"') } };
        const html = fitSiteFonts(after, { before })["/index.html"].code;
        expect(linked(html)).toContain("Outfit");
        expect(html).toContain("Playfair+Display:wght@700");
    });

    it("doesn't let a decorative font in that nobody asked for", () => {
        const after = { ...before, "/src/index.css": { code: theme('"Lobster", cursive', '"Inter"') } };
        expect(fitSiteFonts(after, { before })["/src/index.css"].code).not.toContain("Lobster");
    });
});

describe("the address of the fonts", () => {
    it("asks for the whole range of weights where the font has it", () => {
        expect(fontsHref(["Inter", "Source Serif 4"])).toBe(
            "https://fonts.googleapis.com/css2?family=Inter:wght@400..700&family=Source+Serif+4:wght@400..700&display=swap"
        );
        expect(fontsHref(["Lora"])).toContain("Lora:wght@400;500;600;700");
    });
});
