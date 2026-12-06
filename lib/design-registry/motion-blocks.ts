import type { RegistryComponentEntry } from "./types";

export const MOTION_REGISTRY_ENTRIES: RegistryComponentEntry[] = [
    {
        id: "bento-grid",
        filePath: "/src/components/motion/bento-grid.jsx",
        category: "layout",
        title: "Bento Grid & Bento Card",
        summary: "Asymmetric multi-span editorial/SaaS bento grid with crisp 1px hairlines and responsive 1->3 column breakpoints.",
        exports: ["BentoGrid", "BentoCard"],
        dependencies: [],
        code: `import React from "react";
import { cn } from "../../lib/utils";

export function BentoGrid({ children, className = "" }) {
  return (
    <div
      className={cn(
        "grid grid-cols-1 md:grid-cols-6 gap-4 sm:gap-5 auto-rows-[minmax(180px,auto)]",
        className
      )}
    >
      {children}
    </div>
  );
}

export function BentoCard({
  title,
  description,
  eyebrow,
  icon,
  span = "md:col-span-2",
  children,
  className = "",
}) {
  return (
    <div
      className={cn(
        "group relative flex flex-col justify-between overflow-hidden rounded-2xl border border-[var(--border)] bg-[var(--surface)] p-5 sm:p-6 transition-all duration-200 hover:-translate-y-0.5 hover:border-[var(--accent)]/40",
        span,
        className
      )}
    >
      <div className="min-w-0">
        {(icon || eyebrow) && (
          <div className="mb-3 flex items-center gap-2.5 text-xs font-medium text-[var(--accent)]">
            {icon && (
              <span className="inline-flex h-8 w-8 shrink-0 items-center justify-center rounded-xl bg-[var(--accent)]/12 text-[var(--accent)]">
                {icon}
              </span>
            )}
            {eyebrow && <span className="truncate uppercase tracking-wider">{eyebrow}</span>}
          </div>
        )}
        {title && (
          <h3 className="text-base sm:text-lg font-semibold tracking-tight text-[var(--ink)]">
            {title}
          </h3>
        )}
        {description && (
          <p className="mt-1.5 text-sm text-[var(--muted)] leading-relaxed">
            {description}
          </p>
        )}
      </div>
      {children && <div className="mt-4 min-w-0">{children}</div>}
    </div>
  );
}

export default BentoGrid;
`,
    },
    {
        id: "marquee",
        filePath: "/src/components/motion/marquee.jsx",
        category: "motion",
        title: "Smooth Infinite Marquee",
        summary: "GPU-accelerated dual-track infinite horizontal marquee for logos, testimonials, or status tickers with hover pause.",
        exports: ["Marquee"],
        dependencies: [],
        code: `import React from "react";
import { cn } from "../../lib/utils";

export function Marquee({
  children,
  reverse = false,
  pauseOnHover = true,
  durationSec = 28,
  className = "",
}) {
  return (
    <div
      className={cn(
        "group relative flex w-full overflow-hidden select-none gap-4 [mask-image:linear-gradient(to_right,transparent,black_8%,black_92%,transparent)]",
        className
      )}
    >
      <style>{
        "@keyframes zephyre-marquee-scroll { from { transform: translateX(0); } to { transform: translateX(-100%); } }"
      }</style>
      {[0, 1].map((track) => (
        <div
          key={track}
          aria-hidden={track === 1}
          style={{
            animation: \`zephyre-marquee-scroll \${durationSec}s linear infinite\`,
            animationDirection: reverse ? "reverse" : "normal",
          }}
          className={cn(
            "flex shrink-0 items-center gap-4 min-w-full justify-around",
            pauseOnHover && "group-hover:[animation-play-state:paused]"
          )}
        >
          {children}
        </div>
      ))}
    </div>
  );
}

export default Marquee;
`,
    },
    {
        id: "animated-number-ticker",
        filePath: "/src/components/motion/animated-number-ticker.jsx",
        category: "motion",
        title: "Animated Number Ticker",
        summary: "Viewport-triggered smooth easing KPI counter with locale formatting, decimals, prefix, and suffix support.",
        exports: ["AnimatedNumberTicker"],
        dependencies: [],
        code: `import React, { useEffect, useRef, useState } from "react";
import { cn } from "../../lib/utils";

export function AnimatedNumberTicker({
  value = 0,
  durationMs = 900,
  decimals = 0,
  prefix = "",
  suffix = "",
  className = "",
}) {
  const ref = useRef(null);
  const [display, setDisplay] = useState(0);
  const [hasStarted, setHasStarted] = useState(false);

  useEffect(() => {
    const el = ref.current;
    if (!el || typeof IntersectionObserver === "undefined") {
      setHasStarted(true);
      return undefined;
    }
    const obs = new IntersectionObserver(
      ([entry]) => {
        if (entry?.isIntersecting) {
          setHasStarted(true);
          obs.disconnect();
        }
      },
      { threshold: 0.2 }
    );
    obs.observe(el);
    return () => obs.disconnect();
  }, []);

  useEffect(() => {
    if (!hasStarted) return undefined;
    const numericTarget = Number(value) || 0;
    const start = performance.now();
    let frameId = 0;

    const tick = (now) => {
      const progress = Math.min(1, (now - start) / Math.max(150, durationMs));
      const eased = 1 - Math.pow(1 - progress, 3);
      setDisplay(numericTarget * eased);
      if (progress < 1) {
        frameId = requestAnimationFrame(tick);
      } else {
        setDisplay(numericTarget);
      }
    };

    frameId = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(frameId);
  }, [hasStarted, value, durationMs]);

  const formatted = new Intl.NumberFormat(undefined, {
    minimumFractionDigits: decimals,
    maximumFractionDigits: decimals,
  }).format(display);

  return (
    <span ref={ref} className={cn("tabular-nums", className)}>
      {prefix}
      {formatted}
      {suffix}
    </span>
  );
}

export default AnimatedNumberTicker;
`,
    },
    {
        id: "spotlight-card",
        filePath: "/src/components/motion/spotlight-card.jsx",
        category: "motion",
        title: "Interactive Spotlight Card",
        summary: "Pointer-responsive surface card casting a subtle radial accent sheen on hover without heavy blur stacks.",
        exports: ["SpotlightCard"],
        dependencies: [],
        code: `import React, { useState } from "react";
import { cn } from "../../lib/utils";

export function SpotlightCard({ children, className = "", ...props }) {
  const [coords, setCoords] = useState({ x: 50, y: 50, active: false });

  return (
    <div
      onMouseMove={(e) => {
        const rect = e.currentTarget.getBoundingClientRect();
        if (!rect.width || !rect.height) return;
        setCoords({
          x: ((e.clientX - rect.left) / rect.width) * 100,
          y: ((e.clientY - rect.top) / rect.height) * 100,
          active: true,
        });
      }}
      onMouseLeave={() => setCoords((prev) => ({ ...prev, active: false }))}
      className={cn(
        "relative overflow-hidden rounded-2xl border border-[var(--border)] bg-[var(--surface)] text-[var(--ink)] transition-colors duration-200 hover:border-[var(--accent)]/45",
        className
      )}
      {...props}
    >
      <div
        aria-hidden="true"
        className="pointer-events-none absolute inset-0 transition-opacity duration-300"
        style={{
          opacity: coords.active ? 1 : 0,
          background: \`radial-gradient(360px circle at \${coords.x}% \${coords.y}%, color-mix(in srgb, var(--accent) 14%, transparent), transparent 70%)\`,
        }}
      />
      <div className="relative z-10">{children}</div>
    </div>
  );
}

export default SpotlightCard;
`,
    },
    {
        id: "text-reveal",
        filePath: "/src/components/motion/text-reveal.jsx",
        category: "motion",
        title: "Editorial Text Reveal",
        summary: "Refined headline/copy staggered fade-and-rise reveal with reduced-motion accessibility fallback.",
        exports: ["TextReveal"],
        dependencies: [],
        code: `import React, { useEffect, useState } from "react";
import { cn } from "../../lib/utils";

export function TextReveal({ text = "", as: Tag = "h1", delayMs = 45, className = "" }) {
  const [visible, setVisible] = useState(false);

  useEffect(() => {
    const id = requestAnimationFrame(() => setVisible(true));
    return () => cancelAnimationFrame(id);
  }, []);

  const words = String(text).split(/\\s+/).filter(Boolean);

  return (
    <Tag className={cn("leading-tight tracking-tight", className)}>
      {words.map((word, idx) => (
        <span
          key={\`\${word}-\${idx}\`}
          style={{
            transitionDelay: \`\${Math.min(idx, 10) * delayMs}ms\`,
          }}
          className={cn(
            "inline-block mr-[0.26em] transition-all duration-500 ease-out motion-reduce:transition-none motion-reduce:opacity-100 motion-reduce:translate-y-0",
            visible ? "opacity-100 translate-y-0" : "opacity-0 translate-y-2.5"
          )}
        >
          {word}
        </span>
      ))}
    </Tag>
  );
}

export default TextReveal;
`,
    },
    {
        id: "shimmer-button",
        filePath: "/src/components/motion/shimmer-button.jsx",
        category: "motion",
        title: "Refined Shimmer CTA Button",
        summary: "High-contrast call-to-action button with a tasteful hairline gleam animation driven by CSS accent tokens.",
        exports: ["ShimmerButton"],
        dependencies: [],
        code: `import React from "react";
import { cn } from "../../lib/utils";

export function ShimmerButton({
  children,
  className = "",
  type = "button",
  ...props
}) {
  return (
    <button
      type={type}
      className={cn(
        "group relative inline-flex items-center justify-center gap-2 overflow-hidden rounded-xl bg-[var(--accent)] px-5 py-2.5 text-sm font-medium text-[var(--accent-foreground,#ffffff)] shadow-sm transition-all duration-200 hover:opacity-95 active:scale-[0.98] cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--accent)] focus-visible:ring-offset-2 focus-visible:ring-offset-[var(--bg)]",
        className
      )}
      {...props}
    >
      <span
        aria-hidden="true"
        className="pointer-events-none absolute inset-y-0 -left-full w-1/2 -skew-x-12 bg-white/20 transition-transform duration-700 ease-out group-hover:translate-x-[320%]"
      />
      <span className="relative z-10 inline-flex items-center gap-2">{children}</span>
    </button>
  );
}

export default ShimmerButton;
`,
    },
    {
        id: "floating-navbar",
        filePath: "/src/components/motion/floating-navbar.jsx",
        category: "layout",
        title: "Responsive Floating Navbar",
        summary: "Sticky navigation bar with brand mark, centered view/section tabs, right CTA slot, and accessible mobile Sheet drawer.",
        exports: ["FloatingNavbar"],
        dependencies: [],
        code: `import React, { useState } from "react";
import { Menu, X } from "lucide-react";
import { cn } from "../../lib/utils";

export function FloatingNavbar({
  brand,
  items = [],
  activeId,
  onSelect,
  actions,
  className = "",
}) {
  const [mobileOpen, setMobileOpen] = useState(false);

  return (
    <header
      className={cn(
        "sticky top-0 z-40 w-full border-b border-[var(--border)] bg-[var(--bg)]/85 backdrop-blur-md",
        className
      )}
    >
      <div className="mx-auto flex h-16 max-w-7xl items-center justify-between gap-4 px-4 sm:px-6 lg:px-8">
        <div className="flex items-center gap-3 min-w-0">{brand}</div>

        <nav className="hidden md:flex items-center gap-1 min-w-0">
          {items.map((item) => {
            const isActive = item.id === activeId;
            return (
              <button
                key={item.id}
                type="button"
                onClick={() => onSelect?.(item.id)}
                className={cn(
                  "rounded-lg px-3 py-1.5 text-sm font-medium transition-colors cursor-pointer whitespace-nowrap",
                  isActive
                    ? "bg-[var(--surface)] text-[var(--ink)] border border-[var(--border)]"
                    : "text-[var(--muted)] hover:text-[var(--ink)] hover:bg-[var(--surface)]/60"
                )}
              >
                {item.label}
              </button>
            );
          })}
        </nav>

        <div className="flex items-center gap-2 shrink-0">
          <div className="hidden sm:flex items-center gap-2">{actions}</div>
          <button
            type="button"
            aria-label={mobileOpen ? "Close navigation menu" : "Open navigation menu"}
            aria-expanded={mobileOpen}
            onClick={() => setMobileOpen((prev) => !prev)}
            className="inline-flex md:hidden h-9 w-9 items-center justify-center rounded-lg border border-[var(--border)] bg-[var(--surface)] text-[var(--ink)] cursor-pointer"
          >
            {mobileOpen ? <X className="h-4 w-4" /> : <Menu className="h-4 w-4" />}
          </button>
        </div>
      </div>

      {mobileOpen && (
        <div className="border-t border-[var(--border)] bg-[var(--bg)] px-4 py-3 md:hidden space-y-2">
          <nav className="flex flex-col gap-1">
            {items.map((item) => {
              const isActive = item.id === activeId;
              return (
                <button
                  key={item.id}
                  type="button"
                  onClick={() => {
                    onSelect?.(item.id);
                    setMobileOpen(false);
                  }}
                  className={cn(
                    "w-full text-left rounded-lg px-3 py-2 text-sm font-medium cursor-pointer transition-colors",
                    isActive
                      ? "bg-[var(--surface)] text-[var(--ink)]"
                      : "text-[var(--muted)] hover:text-[var(--ink)] hover:bg-[var(--surface)]/60"
                  )}
                >
                  {item.label}
                </button>
              );
            })}
          </nav>
          {actions && <div className="pt-2 border-t border-[var(--border)] flex flex-wrap gap-2">{actions}</div>}
        </div>
      )}
    </header>
  );
}

export default FloatingNavbar;
`,
    },
];
