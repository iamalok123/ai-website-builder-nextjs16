"use client";

import * as React from "react";
import { cn } from "@/lib/utils";

type HexagonBackgroundProps = React.ComponentProps<"div"> & {
    hexagonProps?: React.ComponentProps<"div">;
    hexagonSize?: number;
    hexagonMargin?: number;
    responsive?: boolean;
};

interface HexCell {
    key: string;
    cx: number;
    cy: number;
}

function drawHexPath(
    ctx: CanvasRenderingContext2D,
    cx: number,
    cy: number,
    halfW: number,
    halfH: number
) {
    ctx.beginPath();
    ctx.moveTo(cx, cy - halfH);
    ctx.lineTo(cx + halfW, cy - halfH * 0.5);
    ctx.lineTo(cx + halfW, cy + halfH * 0.5);
    ctx.lineTo(cx, cy + halfH);
    ctx.lineTo(cx - halfW, cy + halfH * 0.5);
    ctx.lineTo(cx - halfW, cy - halfH * 0.5);
    ctx.closePath();
}

function HexagonBackground({
    className,
    children,
    hexagonProps: _hexagonProps,
    hexagonSize = 60,
    hexagonMargin = 2.5,
    responsive = true,
    ...props
}: HexagonBackgroundProps) {
    void _hexagonProps;
    const containerRef = React.useRef<HTMLDivElement | null>(null);
    const canvasRef = React.useRef<HTMLCanvasElement | null>(null);
    const activeCellsRef = React.useRef<Map<string, number>>(new Map());
    const cellsRef = React.useRef<HexCell[]>([]);
    const geometryRef = React.useRef<{ halfW: number; halfH: number; hexSize: number }>({
        halfW: 30,
        halfH: 33,
        hexSize: hexagonSize,
    });
    const rafIdRef = React.useRef<number | null>(null);
    const lastHoverKeyRef = React.useRef<string | null>(null);
    const prefersReducedMotionRef = React.useRef(false);

    const drawFrame = React.useCallback((now: number) => {
        const canvas = canvasRef.current;
        if (!canvas) return false;
        const ctx = canvas.getContext("2d");
        if (!ctx) return false;

        const dpr = Math.min(window.devicePixelRatio || 1, 2);
        const cssW = canvas.width / dpr;
        const cssH = canvas.height / dpr;
        ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
        ctx.clearRect(0, 0, cssW, cssH);

        const { halfW, halfH } = geometryRef.current;
        const margin = Math.max(1, hexagonMargin);
        const innerHalfW = Math.max(4, halfW - margin * 0.5);
        const innerHalfH = Math.max(4, halfH - margin * 0.55);
        const fadeDurationMs = 700;

        // Prune fully faded cells and track whether any animation remains active
        for (const [key, startTs] of activeCellsRef.current.entries()) {
            if (key !== lastHoverKeyRef.current && now - startTs >= fadeDurationMs) {
                activeCellsRef.current.delete(key);
            }
        }

        for (const cell of cellsRef.current) {
            const activeStart = activeCellsRef.current.get(cell.key);
            let intensity = 0;
            if (activeStart !== undefined) {
                if (cell.key === lastHoverKeyRef.current) {
                    intensity = 1;
                } else {
                    const elapsed = now - activeStart;
                    intensity = Math.max(0, 1 - elapsed / fadeDurationMs);
                }
            }

            // Fill interior dark cell and border glow on hover/touch
            drawHexPath(ctx, cell.cx, cell.cy, innerHalfW, innerHalfH);
            if (intensity > 0) {
                ctx.fillStyle = `rgba(67, 20, 7, ${0.65 * intensity})`;
                ctx.fill();
                ctx.strokeStyle = `rgba(249, 115, 22, ${0.25 + 0.75 * intensity})`;
                ctx.lineWidth = Math.max(1.2, margin * (0.7 + 0.35 * intensity));
                ctx.stroke();
            } else {
                ctx.fillStyle = "#050508";
                ctx.fill();
                ctx.strokeStyle = "rgba(249, 115, 22, 0.25)";
                ctx.lineWidth = Math.max(1, margin * 0.7);
                ctx.stroke();
            }
        }

        return activeCellsRef.current.size > 0 && !prefersReducedMotionRef.current;
    }, [hexagonMargin]);

    const scheduleAnimation = React.useCallback(() => {
        if (rafIdRef.current !== null) return;
        const step = (ts: number) => {
            const shouldContinue = drawFrame(ts);
            if (shouldContinue) {
                rafIdRef.current = window.requestAnimationFrame(step);
            } else {
                rafIdRef.current = null;
            }
        };
        rafIdRef.current = window.requestAnimationFrame(step);
    }, [drawFrame]);

    const rebuildGrid = React.useCallback(() => {
        const container = containerRef.current;
        const canvas = canvasRef.current;
        if (!container || !canvas || typeof window === "undefined") return;

        const rect = container.getBoundingClientRect();
        const width = Math.max(1, Math.floor(rect.width));
        const height = Math.max(1, Math.floor(rect.height));
        const dpr = Math.min(window.devicePixelRatio || 1, 2);

        canvas.width = Math.floor(width * dpr);
        canvas.height = Math.floor(height * dpr);
        canvas.style.width = `${width}px`;
        canvas.style.height = `${height}px`;

        const winWidth = window.innerWidth;
        const effectiveSize = responsive
            ? winWidth < 640
                ? 42
                : winWidth < 1024
                ? 52
                : hexagonSize
            : hexagonSize;

        const hexW = effectiveSize;
        const hexH = effectiveSize * 1.1;
        const stepX = hexW + hexagonMargin;
        const stepY = hexH * 0.75 + hexagonMargin * 0.5;
        const halfW = hexW / 2;
        const halfH = hexH / 2;

        geometryRef.current = { halfW, halfH, hexSize: effectiveSize };

        const rows = Math.ceil(height / stepY) + 2;
        const cols = Math.ceil(width / stepX) + 2;
        const nextCells: HexCell[] = [];

        for (let r = 0; r < rows; r++) {
            const rowOffset = r % 2 === 1 ? stepX / 2 : 0;
            const cy = r * stepY;
            for (let c = 0; c < cols; c++) {
                const cx = c * stepX + rowOffset;
                nextCells.push({
                    key: `${r}-${c}`,
                    cx,
                    cy,
                });
            }
        }

        cellsRef.current = nextCells;
        drawFrame(performance.now());
    }, [drawFrame, hexagonMargin, hexagonSize, responsive]);

    React.useEffect(() => {
        if (typeof window === "undefined") return;
        const motionMedia = window.matchMedia?.("(prefers-reduced-motion: reduce)");
        prefersReducedMotionRef.current = Boolean(motionMedia?.matches);
        const onMotionChange = (e: MediaQueryListEvent) => {
            prefersReducedMotionRef.current = e.matches;
        };
        motionMedia?.addEventListener?.("change", onMotionChange);

        rebuildGrid();
        window.addEventListener("resize", rebuildGrid);

        return () => {
            motionMedia?.removeEventListener?.("change", onMotionChange);
            window.removeEventListener("resize", rebuildGrid);
            if (rafIdRef.current !== null) {
                window.cancelAnimationFrame(rafIdRef.current);
                rafIdRef.current = null;
            }
        };
    }, [rebuildGrid]);

    const activateCellAtClientPoint = React.useCallback(
        (clientX: number, clientY: number, persistHover: boolean) => {
            const canvas = canvasRef.current;
            if (!canvas || prefersReducedMotionRef.current) return;
            const rect = canvas.getBoundingClientRect();
            const px = clientX - rect.left;
            const py = clientY - rect.top;

            const { halfW } = geometryRef.current;
            const maxDistSq = (halfW * 1.15) ** 2;
            let bestKey: string | null = null;
            let bestDistSq = maxDistSq;

            for (const cell of cellsRef.current) {
                const dx = cell.cx - px;
                const dy = cell.cy - py;
                const distSq = dx * dx + dy * dy;
                if (distSq < bestDistSq) {
                    bestDistSq = distSq;
                    bestKey = cell.key;
                }
            }

            if (persistHover) {
                if (lastHoverKeyRef.current && lastHoverKeyRef.current !== bestKey) {
                    activeCellsRef.current.set(lastHoverKeyRef.current, performance.now());
                }
                lastHoverKeyRef.current = bestKey;
            }

            if (bestKey) {
                activeCellsRef.current.set(bestKey, performance.now());
                scheduleAnimation();
            }
        },
        [scheduleAnimation]
    );

    const handlePointerMove = React.useCallback(
        (e: React.PointerEvent<HTMLCanvasElement>) => {
            activateCellAtClientPoint(e.clientX, e.clientY, true);
        },
        [activateCellAtClientPoint]
    );

    const handlePointerLeave = React.useCallback(() => {
        if (lastHoverKeyRef.current) {
            activeCellsRef.current.set(lastHoverKeyRef.current, performance.now());
            lastHoverKeyRef.current = null;
            scheduleAnimation();
        }
    }, [scheduleAnimation]);

    const handleTouchMove = React.useCallback(
        (e: React.TouchEvent<HTMLCanvasElement>) => {
            const touch = e.touches[0];
            if (touch) {
                activateCellAtClientPoint(touch.clientX, touch.clientY, false);
            }
        },
        [activateCellAtClientPoint]
    );

    return (
        <div
            ref={containerRef}
            data-slot="hexagon-background"
            className={cn(
                "relative size-full overflow-hidden dark:bg-neutral-900 bg-neutral-100",
                className
            )}
            {...props}
        >
            <canvas
                ref={canvasRef}
                aria-hidden="true"
                onPointerMove={handlePointerMove}
                onPointerLeave={handlePointerLeave}
                onTouchMove={handleTouchMove}
                className="absolute inset-0 size-full pointer-events-auto cursor-pointer"
            />
            {children}
        </div>
    );
}

export { HexagonBackground, type HexagonBackgroundProps };
