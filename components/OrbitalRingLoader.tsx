import { cn } from "@/lib/utils";
import { PROCESS_LOADER_PRESETS, type ProcessLoaderKind } from "@/lib/process-loader";

/**
 * The loader is the Zephyre ribbon bent into a ring. Only `transform` and `opacity` are animated, so it
 * runs on the compositor and stays smooth while code is streaming. The styles ship with the component.
 */
const RING_MASK = "conic-gradient(transparent 4%, #000 78%)";
const AURORA_LOADER_CSS = `
@keyframes zephyre-aurora-rotate { to { transform: rotate(360deg); } }
@keyframes zephyre-aurora-orb-rotate { to { transform: rotate(360deg); } }
@keyframes zephyre-aurora-letter {
  0%, 60%, 100% { opacity: 0.6; }
  25% { opacity: 1; }
}
.zephyre-aurora-ring, .zephyre-aurora-orb {
  position: absolute;
  inset: 0;
  border-radius: 50%;
  -webkit-mask-image: ${RING_MASK};
  mask-image: ${RING_MASK};
  will-change: transform;
}
.zephyre-aurora-ring {
  background: radial-gradient(closest-side, transparent 75.6%, #ffcf3f 76% 80%, #ffb02e 80.3% 84%, #ff7a26 84.3% 88%, #f4551e 88.3% 92%, #7cc4f8 92.3% 95.6%, #2f7fcb 96% 99.4%, transparent 100%);
  animation: zephyre-aurora-rotate 1.8s linear infinite;
}
.zephyre-aurora-orb {
  background: radial-gradient(closest-side, transparent 48%, #ffb02e 52% 66%, #f4551e 70% 82%, #2f7fcb 86% 97%, transparent 100%);
  animation: zephyre-aurora-orb-rotate 1.1s linear infinite;
}
.zephyre-aurora-letter {
  display: inline-block;
  animation: zephyre-aurora-letter 2s ease-in-out infinite;
}
@media (prefers-reduced-motion: reduce) {
  .zephyre-aurora-ring, .zephyre-aurora-orb { animation-duration: 6s; }
  .zephyre-aurora-letter { animation: none; }
}
`;

function AuroraStyleSheet() {
    return (
        <style href="zephyre-aurora-loader-styles" precedence="high">
            {AURORA_LOADER_CSS}
        </style>
    );
}

interface OrbitalRingLoaderProps {
    size?: number;
    color?: string;
    opacity?: number;
    className?: string;
}

/**
 * Shared 180x180 canonical rotating aurora ring scaled via wrapper transform
 * so rotation and proportional sizing never conflict in CSS animations.
 */
function ScaledAuroraSphere({ size }: { size: number }) {
    const scale = size / 180;
    return (
        <span
            aria-hidden="true"
            className="pointer-events-none absolute inset-0 flex items-center justify-center rounded-full"
        >
            <span
                className="relative block shrink-0 rounded-full"
                style={{
                    width: 180,
                    height: 180,
                    transform: scale === 1 ? undefined : `scale(${scale})`,
                    transformOrigin: "center",
                }}
            >
                <span className="zephyre-aurora-ring" />
            </span>
        </span>
    );
}

/**
 * Compact spinning aurora sphere without inner text for inline status pills,
 * Chat thinking headers, and CodeBlock streaming badges.
 */
export function ZephyreAuroraOrb({
    size = 16,
    className,
}: {
    size?: number;
    className?: string;
}) {
    return (
        <>
            <AuroraStyleSheet />
            <span
                aria-hidden="true"
                className={cn(
                    "relative inline-flex shrink-0 items-center justify-center rounded-full select-none",
                    className
                )}
                style={{ width: size, height: size }}
            >
                <span className="zephyre-aurora-orb" />
            </span>
        </>
    );
}

/**
 * Legacy-compatible crisp spinning SVG loader export.
 */
export function OrbitalRingLoader({
    size = 40,
    color = "currentColor",
    opacity = 1,
    className,
}: OrbitalRingLoaderProps) {
    return (
        <span
            aria-hidden="true"
            className={cn("inline-flex items-center justify-center shrink-0", className)}
            style={{ width: size, height: size, opacity }}
        >
            <svg
                width={size}
                height={size}
                viewBox="0 0 40 40"
                fill="none"
                className="zephyre-orbital-ring-spin block"
            >
                <circle
                    cx="20"
                    cy="20"
                    r="16"
                    stroke={color}
                    strokeWidth="2.75"
                    strokeLinecap="round"
                    strokeDasharray="68 101"
                />
            </svg>
        </span>
    );
}

export interface ZephyreProcessLoaderProps {
    /** Semantic workflow state driving default word inside the orb and default step text. */
    kind?: ProcessLoaderKind;
    /** Optional short single-word override inside the circle (capped cleanly for zero overflow). */
    label?: string;
    /** Single concise step description shown below the orb (no duplicate heading above it). */
    step?: string | null;
    /** Outer circle diameter in px (defaults to 180px matching the Aurora ring). */
    size?: number;
    /** Visual layout: centered hero sphere or compact horizontal pill. */
    layout?: "hero" | "compact";
    className?: string;
}

/**
 * Rotating multi-layer Aurora Ring Loader displaying the singular active phase
 * inside the orb and a single live step description beneath it.
 */
export function ZephyreProcessLoader({
    kind = "generating",
    label,
    step,
    size = 180,
    layout = "hero",
    className,
}: ZephyreProcessLoaderProps) {
    const preset = PROCESS_LOADER_PRESETS[kind];
    const rawWord = (label ?? preset.ringLabel).trim() || preset.ringLabel;
    // Cap inner word to 11 characters so letters remain comfortably centered inside the sphere
    const safeWord = rawWord.length > 11 ? rawWord.slice(0, 11) : rawWord;
    const resolvedStep = step !== undefined ? step : preset.defaultStep;

    if (layout === "compact") {
        return (
            <>
                <AuroraStyleSheet />
                <div
                    role="status"
                    aria-live="polite"
                    className={cn(
                        "inline-flex max-w-full items-center gap-2.5 rounded-full border border-z-line bg-z-surface px-3 py-1.5 text-xs text-z-ink shadow-xl",
                        className
                    )}
                >
                    <ZephyreAuroraOrb size={18} />
                    <span className="font-medium text-z-ink shrink-0">{safeWord}</span>
                    {resolvedStep && (
                        <span className="truncate text-[11px] text-z-muted max-w-52">
                            {resolvedStep}
                        </span>
                    )}
                </div>
            </>
        );
    }

    const scale = size / 180;
    const baseFontPx =
        safeWord.length >= 10
            ? Math.round(16 * scale)
            : safeWord.length >= 8
            ? Math.round(18 * scale)
            : Math.round(19 * scale);

    return (
        <>
            <AuroraStyleSheet />
            <div
                role="status"
                aria-live="polite"
                className={cn(
                    "flex w-full max-w-md flex-col items-center justify-center px-4 text-center select-none",
                    className
                )}
            >
                {/* Outer Circular Aurora Container */}
                <div
                    className="relative flex shrink-0 items-center justify-center rounded-full bg-transparent text-z-ink font-sans font-light"
                    style={{
                        width: size,
                        height: size,
                        fontSize: `${Math.max(12, baseFontPx)}px`,
                    }}
                >
                    <ScaledAuroraSphere size={size} />
                    <span className="relative z-10 flex max-w-[82%] items-center justify-center overflow-hidden px-3 whitespace-nowrap tracking-wide">
                        {Array.from(safeWord).map((char, idx) => (
                            <span
                                key={`${idx}-${char}`}
                                className="zephyre-aurora-letter"
                                style={{ animationDelay: `${(idx * 0.085).toFixed(3)}s` }}
                            >
                                {char === " " ? "\u00A0" : char}
                            </span>
                        ))}
                    </span>
                </div>

                {/* Single Live Step Line Below Orb (No duplicate heading) */}
                {resolvedStep && (
                    <div className="mt-5 flex w-full max-w-xs sm:max-w-sm flex-col items-center min-w-0">
                        <p className="w-full line-clamp-2 wrap-break-word text-xs font-normal leading-relaxed text-z-muted">
                            {resolvedStep}
                        </p>
                    </div>
                )}
            </div>
        </>
    );
}
