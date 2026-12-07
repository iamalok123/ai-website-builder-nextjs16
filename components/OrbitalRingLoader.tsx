import { cn } from "@/lib/utils";
import { PROCESS_LOADER_PRESETS, type ProcessLoaderKind } from "@/lib/process-loader";

interface OrbitalRingLoaderProps {
    size?: number;
    color?: string;
    opacity?: number;
    className?: string;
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
    const scale = Math.max(0.14, size / 180);
    return (
        <span
            aria-hidden="true"
            className={cn(
                "relative inline-flex shrink-0 items-center justify-center rounded-full select-none",
                className
            )}
            style={
                {
                    width: size,
                    height: size,
                    "--aurora-s": scale,
                } as React.CSSProperties
            }
        >
            <span className="zephyre-aurora-ring absolute inset-0" />
        </span>
    );
}

/**
 * Legacy-compatible spinning ring loader export backed by our clean aurora ring orb
 * when `color` is unspecified, or solid minimal ring when a specific stroke is needed.
 */
export function OrbitalRingLoader({
    size = 40,
    color = "#ffffff",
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
    /** Semantic workflow state driving default word, heading, and description. */
    kind?: ProcessLoaderKind;
    /** Optional short single-word override inside the circle (capped cleanly for zero overflow). */
    label?: string;
    /** Optional heading below the sphere. */
    heading?: string;
    /** Optional bounded status detail text rendered below the heading. */
    detail?: string | null;
    /** Outer circle diameter in px (defaults to 180px matching the Aurora ring). */
    size?: number;
    /** Visual layout: centered hero sphere or compact horizontal pill. */
    layout?: "hero" | "compact";
    className?: string;
}

/**
 * Rotating multi-layer Aurora Ring Loader with staggered wavy letter animation inside
 * the sphere and overflow-guarded status typography below.
 */
export function ZephyreProcessLoader({
    kind = "generating",
    label,
    heading,
    detail,
    size = 180,
    layout = "hero",
    className,
}: ZephyreProcessLoaderProps) {
    const preset = PROCESS_LOADER_PRESETS[kind];
    const rawWord = (label ?? preset.ringLabel).trim() || preset.ringLabel;
    // Hard cap inner ring word to 11 characters so it stays centered inside the circle without clipping
    const safeWord = rawWord.length > 11 ? rawWord.slice(0, 11) : rawWord;
    const resolvedHeading = heading ?? preset.heading;
    const resolvedDetail = detail !== undefined ? detail : preset.defaultDetail;

    if (layout === "compact") {
        return (
            <div
                role="status"
                aria-live="polite"
                className={cn(
                    "inline-flex max-w-full items-center gap-2.5 rounded-full border border-white/12 bg-[#141416]/95 px-3 py-1.5 text-xs text-zinc-200 shadow-xl backdrop-blur-md",
                    className
                )}
            >
                <ZephyreAuroraOrb size={18} />
                <span className="font-medium text-zinc-100 shrink-0">{safeWord}</span>
                {resolvedDetail && (
                    <span className="truncate text-[11px] text-zinc-400 max-w-52">
                        {resolvedDetail}
                    </span>
                )}
            </div>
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
                className="relative flex shrink-0 items-center justify-center rounded-full bg-transparent text-white font-sans font-light"
                style={
                    {
                        width: size,
                        height: size,
                        fontSize: `${Math.max(12, baseFontPx)}px`,
                        "--aurora-s": scale,
                    } as React.CSSProperties
                }
            >
                <div className="zephyre-aurora-ring pointer-events-none absolute inset-0 z-0" />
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

            {/* Bounded Status Copy Below Circle (Never overflows circle or pane) */}
            {(resolvedHeading || resolvedDetail) && (
                <div className="mt-5 flex w-full max-w-xs sm:max-w-sm flex-col items-center gap-1 min-w-0">
                    {resolvedHeading && (
                        <p className="w-full truncate text-sm font-medium text-zinc-100">
                            {resolvedHeading}
                        </p>
                    )}
                    {resolvedDetail && (
                        <p className="w-full line-clamp-2 wrap-break-word text-xs leading-relaxed text-zinc-400">
                            {resolvedDetail}
                        </p>
                    )}
                </div>
            )}
        </div>
    );
}
