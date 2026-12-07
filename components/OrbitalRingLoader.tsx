import { cn } from "@/lib/utils";
import { PROCESS_LOADER_PRESETS, type ProcessLoaderKind } from "@/lib/process-loader";

/**
 * Self-contained React 19 hoisted stylesheet so the rotating multi-layer box-shadow
 * ring & staggered letter animation always ship alongside the component in both SSR
 * and Turbopack HMR without relying on external stylesheet invalidation.
 */
const AURORA_LOADER_CSS = `
@keyframes zephyre-aurora-rotate {
  0% {
    transform: rotate(90deg);
    box-shadow:
      inset 0 10px 20px #fff,
      inset 0 20px 30px #ad5fff,
      inset 0 60px 60px #471eec;
  }
  50% {
    transform: rotate(270deg);
    box-shadow:
      inset 0 10px 20px #fff,
      inset 0 20px 10px #d60a47,
      inset 0 40px 60px #311e80;
  }
  100% {
    transform: rotate(450deg);
    box-shadow:
      inset 0 10px 20px #fff,
      inset 0 20px 30px #ad5fff,
      inset 0 60px 60px #471eec;
  }
}
@keyframes zephyre-aurora-letter {
  0%, 100% {
    opacity: 0.42;
    transform: translateY(0) scale(1);
  }
  20% {
    opacity: 1;
    transform: scale(1.15);
  }
  40% {
    opacity: 0.72;
    transform: translateY(0) scale(1);
  }
}
.zephyre-aurora-ring {
  position: absolute;
  inset: 0;
  width: 100%;
  height: 100%;
  border-radius: 50%;
  background-color: transparent;
  animation: 2s linear infinite zephyre-aurora-rotate;
  will-change: transform;
}
@keyframes zephyre-aurora-orb-rotate {
  0% {
    transform: rotate(90deg);
    box-shadow:
      inset 0 2px 4px #fff,
      inset 0 4px 7px #ad5fff,
      inset 0 8px 12px #471eec;
  }
  50% {
    transform: rotate(270deg);
    box-shadow:
      inset 0 2px 4px #fff,
      inset 0 4px 6px #d60a47,
      inset 0 8px 12px #311e80;
  }
  100% {
    transform: rotate(450deg);
    box-shadow:
      inset 0 2px 4px #fff,
      inset 0 4px 7px #ad5fff,
      inset 0 8px 12px #471eec;
  }
}
.zephyre-aurora-orb {
  position: absolute;
  inset: 0;
  width: 100%;
  height: 100%;
  border-radius: 50%;
  background-color: rgba(49, 30, 128, 0.35);
  animation: 1.6s linear infinite zephyre-aurora-orb-rotate;
  will-change: transform;
}
.zephyre-aurora-letter {
  opacity: 0.42;
  display: inline-block;
  animation: 2s ease-in-out infinite zephyre-aurora-letter;
  will-change: opacity, transform;
}
@media (prefers-reduced-motion: reduce) {
  .zephyre-aurora-ring,
  .zephyre-aurora-orb,
  .zephyre-aurora-letter {
    animation-duration: 6s;
  }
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
    // Cap inner word to 11 characters so letters remain comfortably centered inside the sphere
    const safeWord = rawWord.length > 11 ? rawWord.slice(0, 11) : rawWord;
    const resolvedHeading = heading ?? preset.heading;
    const resolvedDetail = detail !== undefined ? detail : preset.defaultDetail;

    if (layout === "compact") {
        return (
            <>
                <AuroraStyleSheet />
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
                    className="relative flex shrink-0 items-center justify-center rounded-full bg-transparent text-white font-sans font-light"
                    style={{
                        width: size,
                        height: size,
                        fontSize: `${Math.max(12, baseFontPx)}px`,
                    }}
                >
                    {/* Subtle outer ambient halo so sphere contour never disappears on obsidian */}
                    <span
                        aria-hidden="true"
                        className="pointer-events-none absolute -inset-4 rounded-full"
                        style={{
                            background:
                                "radial-gradient(circle, rgba(173,95,255,0.16) 0%, rgba(71,30,236,0.08) 48%, transparent 74%)",
                        }}
                    />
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

                {/* Bounded Status Copy Below Circle */}
                {(resolvedHeading || resolvedDetail) && (
                    <div className="mt-6 flex w-full max-w-xs sm:max-w-sm flex-col items-center gap-1 min-w-0">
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
        </>
    );
}
