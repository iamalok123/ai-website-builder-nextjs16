/**
 * The fonts of generated sites. A small set of calm, professional families, each with every weight from
 * regular to bold, so browsers never fake one. Models like to reach for decorative ones and to name fonts
 * that they don't load, so both are settled in code. A font that the person names always wins.
 */

const SANS = [
    "Inter", "Inter Tight", "Geist", "DM Sans", "Manrope", "Plus Jakarta Sans", "Instrument Sans", "Figtree",
    "Hanken Grotesk", "Outfit", "Onest", "Schibsted Grotesk",
];
const SERIF = ["Newsreader", "Source Serif 4"];
export const NUMBER_FONTS = ["Geist Mono", "JetBrains Mono"];
export const SITE_FONTS = [...SANS, ...SERIF];

const DEFAULTS = { display: "Inter Tight", body: "Inter", serif: "Newsreader", mono: "Geist Mono" } as const;
type Role = keyof typeof DEFAULTS;

/** Families that Google has and that sites made earlier may use. New sites get them only on request. */
const OTHER_SERIF = [
    "Fraunces", "Instrument Serif", "Playfair Display", "Cormorant Garamond", "DM Serif Display", "Literata", "Lora",
    "Libre Caslon Text", "Young Serif", "Gloock", "Bodoni Moda", "Zilla Slab", "Roboto Slab", "IBM Plex Serif",
];
const OTHER_SANS = [
    "Bricolage Grotesque", "Space Grotesk", "Syne", "Unbounded", "Archivo", "Archivo Black", "Anton", "Bebas Neue",
    "Oswald", "Barlow Condensed", "Big Shoulders Display", "Familjen Grotesk", "Sora", "Urbanist", "Albert Sans",
    "Work Sans", "Public Sans", "IBM Plex Sans", "Karla", "Rubik", "Nunito", "Nunito Sans", "Fredoka", "Baloo 2",
    "Epilogue", "Red Hat Display", "Chivo", "Poppins", "Lexend",
];
const OTHER_MONO = ["IBM Plex Mono", "DM Mono", "Space Mono", "Spline Sans Mono", "Martian Mono"];

const approved = new Set([...SITE_FONTS, ...NUMBER_FONTS]);
const known = new Set([...approved, ...OTHER_SERIF, ...OTHER_SANS, ...OTHER_MONO]);
const serifs = new Set([...SERIF, ...OTHER_SERIF]);
const monos = new Set([...NUMBER_FONTS, ...OTHER_MONO]);

/** Scripts that the families above can't write. */
const isNoto = (name: string) => /^Noto (Sans|Serif)\b/.test(name);

/** Part of every computer or phone, or not a family at all. */
const SYSTEM =
    /^(inherit|initial|unset|revert|none|serif|sans-serif|monospace|cursive|fantasy|system-ui|emoji|math|ui-[\w-]+|-apple-system|BlinkMacSystemFont|Arial|Helvetica|Helvetica Neue|Segoe UI|Roboto|Georgia|Times|Times New Roman|Cambria|Courier|Courier New|Menlo|Monaco|Consolas|SFMono-Regular|SF [\w ]+|Verdana|Tahoma|Trebuchet MS|Apple Color Emoji)$/i;

const ASKS_FOR_LETTERING =
    /\b(cursive|script|hand-?writ\w*|hand-?letter\w*|calligraph\w*|decorative|retro|vintage|pixel|gothic|blackletter|brush|stencil|slab|condensed)\W+(\w+\W+)?(fonts?|type|typography|typeface|letter\w*|text|headings?|headlines?)\b/i;

/** Words of other languages that are only about lettering, wherever they stand. */
const NAMES_LETTERING = /cursiv|manuscrit|manoscritt|handschrift|handwrit|[ck]all?igra(f|ph)/i;

const escaped = (name: string) => name.replace(/[.*+?^${}()|[\]\\]/g, "\\$&").replace(/ /g, "[ _+-]?");

/** Whether this person asked for this font, by its name or by its kind. */
const isAskedFor = (name: string, request: string) =>
    ASKS_FOR_LETTERING.test(request) || NAMES_LETTERING.test(request) || new RegExp(`(?<![\\w])${escaped(name)}(?![\\w])`, "i").test(request);

const clean = (name: string) => name.replace(/["'`]/g, "").replace(/_/g, " ").trim();

/** `name` when it may be used, otherwise the calm font for that place. */
export function pickFont(name: string, role: Role, request = ""): string {
    const font = clean(name);
    if (approved.has(font) || isNoto(font) || isAskedFor(font, request)) return font;
    if (role === "mono" || monos.has(font)) return DEFAULTS.mono;
    return serifs.has(font) ? DEFAULTS.serif : DEFAULTS[role];
}

export function fontStack(name: string): string {
    const font = clean(name);
    if (monos.has(font)) return `"${font}", ui-monospace, monospace`;
    return serifs.has(font) ? `"${font}", Georgia, "Times New Roman", serif` : `"${font}", system-ui, sans-serif`;
}

/** One stylesheet for these families. */
export function fontsHref(families: string[]): string {
    const query = families.map((name) => {
        // Families that Google may not have are asked for without weights, which every real one can answer.
        const weights = approved.has(name) ? ":wght@400..700" : known.has(name) || isNoto(name) ? ":wght@400;500;600;700" : "";
        return `family=${encodeURIComponent(name).replace(/%20/g, "+")}${weights}`;
    });
    return `https://fonts.googleapis.com/css2?${query.join("&")}&display=swap`;
}

/** No real site has more. Above that every other name gets the calm font without a closer look. */
const MAX_FAMILIES = 12;
/** Fonts are named early in a request, and every name is looked up in it. */
const MAX_REQUEST_CHARS = 20_000;

type Files = Record<string, { code: string }>;

const IN_CSS = /(--font-[\w-]{1,40}|font-family)(\s{0,5}:\s{0,5})([^;{}]{1,400})/g;
const IN_STYLE = /(fontFamily)(\s{0,5}:\s{0,5})("[^"\n]{1,300}"|'[^'\n]{1,300}'|`[^`\n]{1,300}`)/g;
const IN_CLASS = /font-\[(family-name:)?(['"]?)([A-Za-z][A-Za-z0-9_ ]{1,40})\2\]/g;
const FONT_LINK = /[ \t]*<link\b[^>]{0,400}fonts\.(?:googleapis|gstatic)\.com[^>]{0,2000}>[ \t]*\r?\n?/gi;
const FONT_IMPORT = /@import\s{1,5}(?:url\(\s{0,5})?["']?https:\/\/fonts\.googleapis\.com[^\n]{0,2000}?["')]{1,3}[^;\n]{0,40};[ \t]*\r?\n?/gi;

/** The family that is really used: the first of a list. The size and weight names of Tailwind are no families. */
function firstFamily(property: string, value: string): string | null {
    if (/^--font-(weight|size)/.test(property) || value.includes("var(")) return null;
    const name = clean(value.split(",")[0]);
    return /^[A-Za-z][\w -]{1,50}$/.test(name) && !SYSTEM.test(name) ? name : null;
}

const roleOf = (property: string, value: string): Role => {
    if (/mono/i.test(property) || /\bmonospace\b/.test(value)) return "mono";
    if (/(^|[\s,])serif\b/.test(value.replace(/sans-serif/g, ""))) return "serif";
    return /sans|body|text|font-family/.test(property) ? "body" : "display";
};

const linkedFamilies = (code: string) =>
    [...code.matchAll(/fonts\.googleapis\.com\/css2?\?([^"')\s>]{1,2000})/gi)].flatMap(([, query]) =>
        [...query.replace(/&amp;/g, "&").matchAll(/(?:^|&)family=([^&:]{1,80})/g)].map(([, name]) => decode(name))
    );

function decode(name: string): string {
    try {
        return decodeURIComponent(name.replace(/\+/g, " ")).trim();
    } catch {
        return name;
    }
}

/** Goes through every place that sets a font. `change` returns the family to use there. */
function mapFonts(path: string, code: string, change: (name: string, role: Role) => string): string {
    const inValue = (match: string, property: string, colon: string, value: string) => {
        const quote = property === "fontFamily" ? value[0] : "";
        const inner = quote ? value.slice(1, -1) : value;
        const name = firstFamily(property, inner);
        if (!name) return match;
        const next = change(name, roleOf(property === "fontFamily" ? "font-family" : property, inner));
        if (next === name) return match;
        const stack = quote ? fontStack(next).replace(/"/g, quote === "'" ? '"' : "'") : fontStack(next);
        return `${property}${colon}${quote}${stack}${quote}`;
    };
    if (/\.(css|scss|html)$/.test(path)) code = code.replace(IN_CSS, inValue);
    if (/\.(jsx|tsx|js|ts|html)$/.test(path)) {
        code = code
            .replace(IN_STYLE, inValue)
            .replace(IN_CLASS, (match, kind = "", quote: string, raw: string) => {
                const name = clean(raw);
                const next = SYSTEM.test(name) ? name : change(name, "display");
                return next === name ? match : `font-[${kind}${quote}${next.replace(/ /g, "_")}${quote}]`;
            });
    }
    return code;
}

/** Families that the project brings itself. */
const ownFamilies = (files: Files) =>
    new Set(
        Object.values(files).flatMap(({ code }) =>
            [...code.matchAll(/@font-face\s{0,5}\{[^}]{0,2000}?font-family\s{0,5}:\s{0,5}([^;}]{1,100})/g)].map(([, name]) => clean(name))
        )
    );

const isRelevant = (path: string) => /\.(css|scss|html|jsx|tsx)$/.test(path);

/**
 * Makes the fonts of a site calm and makes sure that the ones it uses are loaded.
 * `before` is the project that was changed. What it used already stays, whatever it is.
 */
export function fitSiteFonts(files: Files, options: { request?: string; before?: Files | null }): Files {
    const { before } = options;
    const request = (options.request ?? "").slice(0, MAX_REQUEST_CHARS);
    const page = files["/index.html"] ? "/index.html" : null;
    if (!page) return files;

    const own = ownFamilies(files);
    const kept = new Set<string>();
    for (const [path, { code }] of Object.entries(before ?? {})) {
        if (isRelevant(path)) mapFonts(path, code, (name) => (kept.add(name), name));
        linkedFamilies(code).forEach((name) => kept.add(name));
    }

    const used = new Set<string>();
    const picked = new Map<string, string>();
    const pickOnce = (name: string, role: Role) => {
        const key = `${role}:${name}`;
        const font = picked.get(key) ?? pickFont(name, role, picked.size < MAX_FAMILIES * 4 && used.size < MAX_FAMILIES ? request : "");
        picked.set(key, font);
        return font;
    };
    const out: Files = { ...files };
    for (const [path, { code }] of Object.entries(files)) {
        if (!isRelevant(path)) continue;
        const next = mapFonts(path, code, (name, role) => {
            if (own.has(name)) return name;
            const font = kept.has(name) ? name : pickOnce(name, role);
            used.add(font);
            return font;
        });
        if (next !== code) out[path] = { ...files[path], code: next };
    }

    const linked = new Set(Object.entries(out).flatMap(([path, { code }]) => (isRelevant(path) ? linkedFamilies(code) : [])));
    if (before) {
        const missing = [...used].filter((name) => !linked.has(name) && (known.has(name) || isNoto(name) || !kept.has(name)));
        if (missing.length > 0) out[page] = { ...out[page], code: withLinks(out[page].code, missing) };
        return out;
    }

    if (used.size === 0) return out;
    for (const path of Object.keys(out)) {
        if (/\.s?css$/.test(path) && out[path].code.includes("fonts.googleapis.com")) {
            out[path] = { ...out[path], code: out[path].code.replace(FONT_IMPORT, "") };
        }
    }
    out[page] = { ...out[page], code: withLinks(out[page].code.replace(FONT_LINK, ""), [...used]) };
    return out;
}

function withLinks(html: string, families: string[]): string {
    // One family that Google doesn't have makes it refuse the whole address.
    const sure = families.filter((name) => known.has(name) || isNoto(name));
    const addresses = [...(sure.length > 0 ? [sure] : []), ...families.filter((name) => !sure.includes(name)).map((name) => [name])];
    const links = [
        ...(html.includes("fonts.gstatic.com")
            ? []
            : [
                  '    <link rel="preconnect" href="https://fonts.googleapis.com" />',
                  '    <link rel="preconnect" href="https://fonts.gstatic.com" crossorigin />',
              ]),
        ...addresses.map((names) => `    <link rel="stylesheet" href="${fontsHref(names)}" />`),
    ].join("\n");
    return /<\/head>/i.test(html) ? html.replace(/[ \t]*<\/head>/i, `${links}\n  </head>`) : `${links}\n${html}`;
}
