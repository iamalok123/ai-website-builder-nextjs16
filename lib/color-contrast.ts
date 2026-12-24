/** Small colour helpers so every generated palette is readable in light and dark mode. */

type Rgb = [number, number, number];

export function parseHex(hex: string): Rgb {
    let h = hex.replace("#", "");
    if (h.length === 3) h = [...h].map((c) => c + c).join("");
    return [0, 2, 4].map((i) => parseInt(h.slice(i, i + 2), 16)) as Rgb;
}

const toHex = (rgb: number[]) =>
    `#${rgb.map((v) => Math.round(Math.min(255, Math.max(0, v))).toString(16).padStart(2, "0")).join("")}`;

/** Mixes `amount` (0-1) of `b` into `a`. */
export function mix(a: string, b: string, amount: number): string {
    const [x, y] = [parseHex(a), parseHex(b)];
    return toHex(x.map((v, i) => v + (y[i] - v) * amount));
}

export function luminance(hex: string): number {
    const [r, g, b] = parseHex(hex).map((v) => {
        const c = v / 255;
        return c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4;
    });
    return 0.2126 * r + 0.7152 * g + 0.0722 * b;
}

/** WCAG contrast ratio, 1 to 21. */
export function contrast(a: string, b: string): number {
    const [hi, lo] = [luminance(a), luminance(b)].sort((x, y) => y - x);
    return (hi + 0.05) / (lo + 0.05);
}

/**
 * Moves `color` towards black or white in small steps until it reaches `min`
 * contrast on every background. Returns it untouched when it already does.
 */
export function ensureContrast(color: string, backgrounds: string[], min: number): string {
    const passes = (c: string) => backgrounds.every((bg) => contrast(c, bg) >= min);
    if (passes(color)) return color;
    const average = backgrounds.reduce((sum, bg) => sum + luminance(bg), 0) / backgrounds.length;
    const target = average > 0.18 ? "#000000" : "#ffffff";
    for (let step = 1; step <= 20; step++) {
        const next = mix(color, target, step * 0.05);
        if (passes(next)) return next;
    }
    return target;
}
