"use client";

import { useEffect, useRef } from "react";
import { cn } from "@/lib/utils";

type Point = [x: number, y: number];

/** An open loop, entered at its lower right (turn 1) or lower left (turn -1), run over the top. */
function loop(cx: number, cy: number, turn: 1 | -1): Point[] {
    return [-40, 0, 45, 90, 135, 180, 220].map((degrees): Point => {
        const angle = (degrees * Math.PI) / 180;
        return [cx + turn * 0.094 * Math.cos(angle), cy - 0.175 * Math.sin(angle)];
    });
}

/**
 * Centre lines, in fractions of the canvas box. Wide screens get two open loops, one either side of
 * the prompt box. Narrower ones have no room beside the text, so the band weaves behind the box instead.
 */
const PATHS: Record<"hero" | "close" | "projects", { wide: Point[]; narrow: Point[] }> = {
    hero: {
        wide: [
            [-0.08, 0.86], [0.06, 0.73], ...loop(0.115, 0.42, 1), [0.18, 0.67], [0.33, 0.68], [0.5, 0.62],
            [0.66, 0.62], [0.8, 0.57], ...loop(0.885, 0.31, 1), [0.95, 0.56], [1.08, 0.66],
        ],
        narrow: [
            [-0.15, 0.5], [0.12, 0.56], [0.5, 0.6], [0.88, 0.67], [0.99, 0.745], [0.85, 0.81], [0.45, 0.8],
            [0.1, 0.83], [-0.15, 0.9],
        ],
    },
    close: {
        wide: [
            [1.08, 0.84], [0.94, 0.72], ...loop(0.885, 0.36, -1), [0.82, 0.65], [0.67, 0.69], [0.5, 0.64],
            [0.33, 0.69], [0.18, 0.65], ...loop(0.115, 0.34, -1), [0.05, 0.63], [-0.08, 0.76],
        ],
        narrow: [
            [1.15, 0.5], [0.85, 0.56], [0.5, 0.62], [0.12, 0.68], [0.0, 0.8], [0.2, 0.88], [0.6, 0.9], [1.15, 0.82],
        ],
    },
    // One long wave behind the prompt box.
    projects: {
        wide: [[-0.08, 0.3], [0.1, 0.44], [0.24, 0.76], [0.42, 0.73], [0.6, 0.68], [0.78, 0.75], [0.92, 0.5], [1.08, 0.3]],
        narrow: [[-0.15, 0.5], [0.15, 0.62], [0.5, 0.72], [0.85, 0.8], [1.15, 0.72]],
    },
};

/** Sunrise stripes: gold from the logo, tangerine from the buttons, then sky. */
const STRIPES = ["#ffcf3f", "#ffb02e", "#ff7a26", "#f4551e", "#7cc4f8", "#2f7fcb"];
/** Below this canvas width the side loops would run into the headline. */
const LOOPS_FROM = 1290;
const SEGMENTS = 260;
const SHADES = 40;

function shade(hex: string, k: number) {
    const n = parseInt(hex.slice(1), 16);
    const channel = (shift: number) => Math.round(((n >> shift) & 255) * k);
    return `rgb(${channel(16)},${channel(8)},${channel(0)})`;
}

const PALETTE = STRIPES.map((hex) =>
    Array.from({ length: SHADES }, (_, i) => shade(hex, 0.86 + (0.14 * i) / (SHADES - 1)))
);

function catmullRom(p0: number, p1: number, p2: number, p3: number, t: number) {
    const t2 = t * t;
    const t3 = t2 * t;
    return (
        0.5 *
        (2 * p1 + (p2 - p0) * t + (2 * p0 - 5 * p1 + 4 * p2 - p3) * t2 + (3 * p1 - p0 - 3 * p2 + p3) * t3)
    );
}

/**
 * The Zephyre ribbon: one striped band that draws itself in, then drifts as if in a light wind and
 * leans away from the pointer. Painted segment by segment so it passes over itself correctly.
 * Decorative only. It stops when off screen and stays still when reduced motion is requested.
 */
export function WindRibbon({ path, className }: { path: keyof typeof PATHS; className?: string }) {
    const canvasRef = useRef<HTMLCanvasElement>(null);

    useEffect(() => {
        const canvas = canvasRef.current;
        const ctx = canvas?.getContext("2d");
        if (!canvas || !ctx) return;

        const paths = PATHS[path];
        const reduced = window.matchMedia("(prefers-reduced-motion: reduce)");
        const pointer = { x: -1e4, y: -1e4, strength: 0, target: 0 };
        let width = 0;
        let height = 0;
        let frame = 0;
        let visible = false;
        let drawn = reduced.matches ? 1 : 0;
        let clock = 0;
        let last = 0;

        const paint = () => {
            ctx.clearRect(0, 0, width, height);
            const base = width < LOOPS_FROM ? paths.narrow : paths.wide;
            const half = Math.max(20, Math.min(44, width * 0.031));
            const points = base.map(([x, y], i): Point => [
                x * width + Math.sin(clock * 0.5 + i * 1.3) * width * 0.006,
                y * height + Math.sin(clock * 0.62 + i * 0.9) * height * 0.018,
            ]);

            const center: Point[] = [];
            const spans = points.length - 1;
            for (let i = 0; i <= SEGMENTS; i++) {
                const u = (i / SEGMENTS) * spans;
                const k = Math.min(Math.floor(u), spans - 1);
                const t = u - k;
                const at = (n: number) => points[Math.max(0, Math.min(spans, n))];
                let x = catmullRom(at(k - 1)[0], at(k)[0], at(k + 1)[0], at(k + 2)[0], t);
                let y = catmullRom(at(k - 1)[1], at(k)[1], at(k + 1)[1], at(k + 2)[1], t);
                const dx = x - pointer.x;
                const dy = y - pointer.y;
                const push = pointer.strength * 34 * Math.exp(-(dx * dx + dy * dy) / 26000);
                const distance = Math.hypot(dx, dy) || 1;
                x += (dx / distance) * push;
                y += (dy / distance) * push;
                center.push([x, y]);
            }

            const shown = Math.floor(SEGMENTS * drawn);
            let previous: { x: number; y: number; nx: number; ny: number } | null = null;
            for (let i = 0; i <= shown; i++) {
                const a = center[Math.max(0, i - 1)];
                const b = center[Math.min(SEGMENTS, i + 1)];
                const length = Math.hypot(b[0] - a[0], b[1] - a[1]) || 1;
                // The band banks as it travels: wide and bright when face-on, narrower and deeper when tilted.
                const face = 0.5 + 0.5 * Math.cos((i / SEGMENTS) * Math.PI * 9 + Math.sin(clock * 0.4) * 0.5);
                const spread = half * (0.6 + 0.4 * face);
                const edge = {
                    x: center[i][0],
                    y: center[i][1],
                    nx: (-(b[1] - a[1]) / length) * spread,
                    ny: ((b[0] - a[0]) / length) * spread,
                };
                if (previous) {
                    const tone = Math.round(face * (SHADES - 1));
                    for (let s = 0; s < STRIPES.length; s++) {
                        const from = (s / STRIPES.length) * 2 - 1;
                        const to = ((s + 1) / STRIPES.length) * 2 - 1;
                        ctx.fillStyle = PALETTE[s][tone];
                        ctx.strokeStyle = PALETTE[s][tone];
                        ctx.beginPath();
                        ctx.moveTo(previous.x + previous.nx * from, previous.y + previous.ny * from);
                        ctx.lineTo(edge.x + edge.nx * from, edge.y + edge.ny * from);
                        ctx.lineTo(edge.x + edge.nx * to, edge.y + edge.ny * to);
                        ctx.lineTo(previous.x + previous.nx * to, previous.y + previous.ny * to);
                        ctx.closePath();
                        ctx.fill();
                        ctx.stroke();
                    }
                }
                previous = edge;
            }
        };

        const tick = (now: number) => {
            const dt = Math.min(0.05, (now - (last || now)) / 1000);
            last = now;
            clock += dt;
            drawn += (1 - drawn) * (1 - Math.exp(-dt * 2.4));
            if (drawn > 0.997) drawn = 1;
            pointer.strength += (pointer.target - pointer.strength) * Math.min(1, dt * 5);
            paint();
            frame = requestAnimationFrame(tick);
        };

        const update = () => {
            cancelAnimationFrame(frame);
            last = 0;
            if (!visible || document.hidden) return;
            if (reduced.matches) {
                drawn = 1;
                paint();
            } else {
                frame = requestAnimationFrame(tick);
            }
        };

        const resize = () => {
            const ratio = Math.min(window.devicePixelRatio || 1, 1.75);
            width = canvas.clientWidth;
            height = canvas.clientHeight;
            canvas.width = Math.round(width * ratio);
            canvas.height = Math.round(height * ratio);
            ctx.setTransform(ratio, 0, 0, ratio, 0, 0);
            // Overlaps neighbouring segments enough to hide the joins on a black page.
            ctx.lineWidth = 1.4;
            paint();
        };

        const onPointer = (event: PointerEvent) => {
            if (event.pointerType !== "mouse") return;
            const rect = canvas.getBoundingClientRect();
            pointer.x = event.clientX - rect.left;
            pointer.y = event.clientY - rect.top;
            pointer.target = pointer.y > -80 && pointer.y < rect.height + 80 ? 1 : 0;
        };

        const sizes = new ResizeObserver(resize);
        sizes.observe(canvas);
        const views = new IntersectionObserver(([entry]) => {
            visible = entry.isIntersecting;
            update();
        });
        views.observe(canvas);
        document.addEventListener("visibilitychange", update);
        reduced.addEventListener("change", update);
        window.addEventListener("pointermove", onPointer, { passive: true });

        return () => {
            cancelAnimationFrame(frame);
            sizes.disconnect();
            views.disconnect();
            document.removeEventListener("visibilitychange", update);
            reduced.removeEventListener("change", update);
            window.removeEventListener("pointermove", onPointer);
        };
    }, [path]);

    return (
        <canvas
            ref={canvasRef}
            aria-hidden="true"
            className={cn("pointer-events-none absolute inset-0 size-full", className)}
        />
    );
}
