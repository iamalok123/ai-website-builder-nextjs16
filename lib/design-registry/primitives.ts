import type { RegistryComponentEntry } from "./types";

export const PRIMITIVE_REGISTRY_ENTRIES: RegistryComponentEntry[] = [
    {
        id: "button",
        filePath: "/src/components/ui/button.jsx",
        category: "primitive",
        title: "Button",
        summary: "Accessible button primitive with primary, secondary, outline, ghost, and size variants styled via semantic tokens.",
        exports: ["Button"],
        dependencies: [],
        code: `import React from "react";
import { cn } from "../../lib/utils";

const VARIANT_CLASSES = {
  primary:
    "bg-[var(--accent)] text-[var(--accent-foreground,#ffffff)] hover:opacity-90 shadow-sm",
  secondary:
    "bg-[var(--surface-elevated,var(--surface))] text-[var(--ink)] border border-[var(--border)] hover:opacity-90",
  outline:
    "bg-transparent text-[var(--ink)] border border-[var(--border)] hover:bg-[var(--surface)]",
  ghost:
    "bg-transparent text-[var(--ink)] hover:bg-[var(--surface)]",
  destructive:
    "bg-red-600 text-white hover:bg-red-500 shadow-sm",
};

const SIZE_CLASSES = {
  sm: "h-9 px-3 text-xs rounded-lg gap-1.5",
  md: "h-10 px-4 text-sm rounded-xl gap-2",
  lg: "h-11 px-6 text-sm rounded-xl gap-2",
  icon: "h-10 w-10 p-0 rounded-xl",
};

export function Button({
  children,
  variant = "primary",
  size = "md",
  className = "",
  type = "button",
  ...props
}) {
  return (
    <button
      type={type}
      className={cn(
        "inline-flex items-center justify-center font-medium transition-all duration-150 cursor-pointer select-none whitespace-nowrap focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--accent)] focus-visible:ring-offset-2 focus-visible:ring-offset-[var(--bg)] active:scale-[0.98] disabled:pointer-events-none disabled:opacity-50",
        VARIANT_CLASSES[variant] || VARIANT_CLASSES.primary,
        SIZE_CLASSES[size] || SIZE_CLASSES.md,
        className
      )}
      {...props}
    >
      {children}
    </button>
  );
}

export default Button;
`,
    },
    {
        id: "card",
        filePath: "/src/components/ui/card.jsx",
        category: "primitive",
        title: "Card",
        summary: "Structured surface container with CardHeader, CardTitle, CardDescription, CardContent, and CardFooter.",
        exports: ["Card", "CardHeader", "CardTitle", "CardDescription", "CardContent", "CardFooter"],
        dependencies: [],
        code: `import React from "react";
import { cn } from "../../lib/utils";

export function Card({ children, className = "", ...props }) {
  return (
    <div
      className={cn(
        "rounded-2xl border border-[var(--border)] bg-[var(--surface)] text-[var(--ink)] shadow-sm transition-colors",
        className
      )}
      {...props}
    >
      {children}
    </div>
  );
}

export function CardHeader({ children, className = "", ...props }) {
  return (
    <div className={cn("flex flex-col gap-1.5 p-5 sm:p-6", className)} {...props}>
      {children}
    </div>
  );
}

export function CardTitle({ children, className = "", ...props }) {
  return (
    <h3
      className={cn(
        "text-base sm:text-lg font-semibold tracking-tight text-[var(--ink)] leading-snug",
        className
      )}
      {...props}
    >
      {children}
    </h3>
  );
}

export function CardDescription({ children, className = "", ...props }) {
  return (
    <p
      className={cn("text-sm text-[var(--muted)] leading-relaxed", className)}
      {...props}
    >
      {children}
    </p>
  );
}

export function CardContent({ children, className = "", ...props }) {
  return (
    <div className={cn("px-5 pb-5 sm:px-6 sm:pb-6", className)} {...props}>
      {children}
    </div>
  );
}

export function CardFooter({ children, className = "", ...props }) {
  return (
    <div
      className={cn(
        "flex items-center justify-between gap-3 px-5 py-4 sm:px-6 border-t border-[var(--border)]",
        className
      )}
      {...props}
    >
      {children}
    </div>
  );
}

export default Card;
`,
    },
    {
        id: "badge",
        filePath: "/src/components/ui/badge.jsx",
        category: "primitive",
        title: "Badge",
        summary: "Compact pill badge with default, accent, outline, success, and warning variants.",
        exports: ["Badge"],
        dependencies: [],
        code: `import React from "react";
import { cn } from "../../lib/utils";

const BADGE_VARIANTS = {
  default:
    "bg-[var(--surface-elevated,var(--surface))] text-[var(--ink)] border border-[var(--border)]",
  accent:
    "bg-[var(--accent)]/12 text-[var(--accent)] border border-[var(--accent)]/25",
  outline:
    "bg-transparent text-[var(--muted)] border border-[var(--border)]",
  success:
    "bg-emerald-500/12 text-emerald-600 dark:text-emerald-400 border border-emerald-500/25",
  warning:
    "bg-amber-500/12 text-amber-600 dark:text-amber-400 border border-amber-500/25",
};

export function Badge({ children, variant = "default", className = "", ...props }) {
  return (
    <span
      className={cn(
        "inline-flex items-center gap-1 rounded-full px-2.5 py-0.5 text-xs font-medium tracking-tight whitespace-nowrap",
        BADGE_VARIANTS[variant] || BADGE_VARIANTS.default,
        className
      )}
      {...props}
    >
      {children}
    </span>
  );
}

export default Badge;
`,
    },
    {
        id: "input",
        filePath: "/src/components/ui/input.jsx",
        category: "primitive",
        title: "Input & Textarea",
        summary: "Accessible Input, Textarea, and Label form fields styled to semantic surface and border tokens.",
        exports: ["Input", "Textarea", "Label"],
        dependencies: [],
        code: `import React from "react";
import { cn } from "../../lib/utils";

export function Label({ children, className = "", ...props }) {
  return (
    <label
      className={cn(
        "block text-xs font-medium text-[var(--ink)] mb-1.5 tracking-tight",
        className
      )}
      {...props}
    >
      {children}
    </label>
  );
}

export function Input({ className = "", type = "text", ...props }) {
  return (
    <input
      type={type}
      className={cn(
        "flex h-10 w-full rounded-xl border border-[var(--border)] bg-[var(--bg)] px-3.5 py-2 text-sm text-[var(--ink)] placeholder:text-[var(--muted)] transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--accent)] focus-visible:border-transparent disabled:cursor-not-allowed disabled:opacity-50",
        className
      )}
      {...props}
    />
  );
}

export function Textarea({ className = "", rows = 3, ...props }) {
  return (
    <textarea
      rows={rows}
      className={cn(
        "flex w-full rounded-xl border border-[var(--border)] bg-[var(--bg)] px-3.5 py-2.5 text-sm text-[var(--ink)] placeholder:text-[var(--muted)] transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--accent)] focus-visible:border-transparent disabled:cursor-not-allowed disabled:opacity-50 resize-y",
        className
      )}
      {...props}
    />
  );
}

export default Input;
`,
    },
    {
        id: "dialog",
        filePath: "/src/components/ui/dialog.jsx",
        category: "primitive",
        title: "Dialog",
        summary: "Accessible modal dialog with Escape key close, backdrop dismiss, scroll locking, and DialogContent/Header/Title/Footer.",
        exports: ["Dialog", "DialogContent", "DialogHeader", "DialogTitle", "DialogDescription", "DialogFooter"],
        dependencies: [],
        code: `import React, { useEffect } from "react";
import { X } from "lucide-react";
import { cn } from "../../lib/utils";

export function Dialog({ open, onOpenChange, children }) {
  useEffect(() => {
    if (!open) return undefined;
    const handleKey = (e) => {
      if (e.key === "Escape") onOpenChange?.(false);
    };
    const prevOverflow = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    window.addEventListener("keydown", handleKey);
    return () => {
      document.body.style.overflow = prevOverflow;
      window.removeEventListener("keydown", handleKey);
    };
  }, [open, onOpenChange]);

  if (!open) return null;

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center p-4"
      role="dialog"
      aria-modal="true"
    >
      <div
        className="fixed inset-0 bg-black/55 backdrop-blur-xs transition-opacity"
        onClick={() => onOpenChange?.(false)}
      />
      <div className="relative z-10 w-full max-w-lg max-h-[90vh] overflow-y-auto rounded-2xl border border-[var(--border)] bg-[var(--surface)] text-[var(--ink)] shadow-2xl">
        {children}
      </div>
    </div>
  );
}

export function DialogContent({ children, className = "", onClose }) {
  return (
    <div className={cn("relative p-5 sm:p-6", className)}>
      {onClose && (
        <button
          type="button"
          onClick={onClose}
          aria-label="Close modal"
          className="absolute right-4 top-4 inline-flex h-8 w-8 items-center justify-center rounded-lg text-[var(--muted)] hover:bg-[var(--bg)] hover:text-[var(--ink)] cursor-pointer transition-colors"
        >
          <X className="h-4 w-4" />
        </button>
      )}
      {children}
    </div>
  );
}

export function DialogHeader({ children, className = "" }) {
  return <div className={cn("flex flex-col gap-1.5 mb-4 pr-8", className)}>{children}</div>;
}

export function DialogTitle({ children, className = "" }) {
  return (
    <h2 className={cn("text-lg font-semibold tracking-tight text-[var(--ink)]", className)}>
      {children}
    </h2>
  );
}

export function DialogDescription({ children, className = "" }) {
  return <p className={cn("text-sm text-[var(--muted)]", className)}>{children}</p>;
}

export function DialogFooter({ children, className = "" }) {
  return (
    <div className={cn("mt-6 flex flex-wrap items-center justify-end gap-2.5", className)}>
      {children}
    </div>
  );
}

export default Dialog;
`,
    },
    {
        id: "tabs",
        filePath: "/src/components/ui/tabs.jsx",
        category: "primitive",
        title: "Tabs",
        summary: "Accessible Tabs, TabsList, TabsTrigger, and TabsContent supporting controlled and uncontrolled switching.",
        exports: ["Tabs", "TabsList", "TabsTrigger", "TabsContent"],
        dependencies: [],
        code: `import React, { createContext, useContext, useState } from "react";
import { cn } from "../../lib/utils";

const TabsContext = createContext(null);

export function Tabs({ value, defaultValue = "", onValueChange, children, className = "" }) {
  const [internal, setInternal] = useState(defaultValue);
  const current = value !== undefined ? value : internal;

  const setTab = (next) => {
    if (value === undefined) setInternal(next);
    onValueChange?.(next);
  };

  return (
    <TabsContext.Provider value={{ current, setTab }}>
      <div className={cn("w-full", className)}>{children}</div>
    </TabsContext.Provider>
  );
}

export function TabsList({ children, className = "" }) {
  return (
    <div
      role="tablist"
      className={cn(
        "inline-flex flex-wrap items-center gap-1 rounded-xl border border-border bg-(--surface) p-1",
        className
      )}
    >
      {children}
    </div>
  );
}

export function TabsTrigger({ value, children, className = "" }) {
  const ctx = useContext(TabsContext);
  const active = ctx?.current === value;

  return (
    <button
      type="button"
      role="tab"
      aria-selected={active}
      onClick={() => ctx?.setTab(value)}
      className={cn(
        "inline-flex items-center justify-center rounded-lg px-3 py-1.5 text-xs sm:text-sm font-medium transition-all cursor-pointer whitespace-nowrap",
        active
          ? "bg-[var(--accent)] text-[var(--accent-foreground,#ffffff)] shadow-xs"
          : "text-[var(--muted)] hover:text-[var(--ink)] hover:bg-[var(--bg)]/60",
        className
      )}
    >
      {children}
    </button>
  );
}

export function TabsContent({ value, children, className = "" }) {
  const ctx = useContext(TabsContext);
  if (ctx?.current !== value) return null;

  return (
    <div role="tabpanel" className={cn("mt-4 focus-visible:outline-none", className)}>
      {children}
    </div>
  );
}

export default Tabs;
`,
    },
    {
        id: "dropdown-menu",
        filePath: "/src/components/ui/dropdown-menu.jsx",
        category: "primitive",
        title: "Dropdown Menu",
        summary: "Lightweight accessible dropdown menu with outside-click & Escape handling and aligned popovers.",
        exports: ["DropdownMenu", "DropdownMenuTrigger", "DropdownMenuContent", "DropdownMenuItem", "DropdownMenuSeparator"],
        dependencies: [],
        code: `import React, { createContext, useContext, useEffect, useRef, useState } from "react";
import { cn } from "../../lib/utils";

const MenuContext = createContext(null);

export function DropdownMenu({ children, className = "" }) {
  const [open, setOpen] = useState(false);
  const rootRef = useRef(null);

  useEffect(() => {
    if (!open) return undefined;
    const onPointer = (e) => {
      if (rootRef.current && !rootRef.current.contains(e.target)) {
        setOpen(false);
      }
    };
    const onKey = (e) => {
      if (e.key === "Escape") setOpen(false);
    };
    window.addEventListener("mousedown", onPointer);
    window.addEventListener("keydown", onKey);
    return () => {
      window.removeEventListener("mousedown", onPointer);
      window.removeEventListener("keydown", onKey);
    };
  }, [open]);

  return (
    <MenuContext.Provider value={{ open, setOpen }}>
      <div ref={rootRef} className={cn("relative inline-block", className)}>
        {children}
      </div>
    </MenuContext.Provider>
  );
}

export function DropdownMenuTrigger({ children, className = "" }) {
  const ctx = useContext(MenuContext);
  return (
    <button
      type="button"
      aria-expanded={Boolean(ctx?.open)}
      onClick={() => ctx?.setOpen((prev) => !prev)}
      className={cn(
        "inline-flex items-center gap-2 rounded-xl border border-[var(--border)] bg-[var(--surface)] px-3 py-2 text-sm font-medium text-[var(--ink)] hover:opacity-90 cursor-pointer",
        className
      )}
    >
      {children}
    </button>
  );
}

export function DropdownMenuContent({ children, align = "end", className = "" }) {
  const ctx = useContext(MenuContext);
  if (!ctx?.open) return null;

  return (
    <div
      role="menu"
      className={cn(
        "absolute z-40 mt-2 min-w-44 rounded-xl border border-[var(--border)] bg-[var(--surface)] p-1.5 shadow-xl",
        align === "start" ? "left-0" : "right-0",
        className
      )}
    >
      {children}
    </div>
  );
}

export function DropdownMenuItem({ children, onClick, className = "" }) {
  const ctx = useContext(MenuContext);
  return (
    <button
      type="button"
      role="menuitem"
      onClick={(e) => {
        onClick?.(e);
        ctx?.setOpen(false);
      }}
      className={cn(
        "flex w-full items-center gap-2 rounded-lg px-2.5 py-2 text-left text-sm text-[var(--ink)] hover:bg-[var(--bg)] cursor-pointer transition-colors",
        className
      )}
    >
      {children}
    </button>
  );
}

export function DropdownMenuSeparator({ className = "" }) {
  return <div className={cn("my-1 h-px bg-[var(--border)]", className)} />;
}

export default DropdownMenu;
`,
    },
    {
        id: "sheet",
        filePath: "/src/components/ui/sheet.jsx",
        category: "primitive",
        title: "Slide-Over Sheet",
        summary: "Responsive slide-over drawer (right, left, bottom) for mobile navigation menus, carts, and inspector panels.",
        exports: ["Sheet", "SheetContent", "SheetHeader", "SheetTitle", "SheetDescription"],
        dependencies: [],
        code: `import React, { useEffect } from "react";
import { X } from "lucide-react";
import { cn } from "../../lib/utils";

const SIDE_CLASSES = {
  right: "inset-y-0 right-0 w-full max-w-md border-l",
  left: "inset-y-0 left-0 w-full max-w-sm border-r",
  bottom: "inset-x-0 bottom-0 w-full max-h-[85vh] border-t rounded-t-2xl",
};

export function Sheet({ open, onOpenChange, side = "right", children, className = "" }) {
  useEffect(() => {
    if (!open) return undefined;
    const onKey = (e) => {
      if (e.key === "Escape") onOpenChange?.(false);
    };
    const prevOverflow = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    window.addEventListener("keydown", onKey);
    return () => {
      document.body.style.overflow = prevOverflow;
      window.removeEventListener("keydown", onKey);
    };
  }, [open, onOpenChange]);

  if (!open) return null;

  return (
    <div className="fixed inset-0 z-50 flex" role="dialog" aria-modal="true">
      <div
        className="fixed inset-0 bg-black/50 backdrop-blur-xs"
        onClick={() => onOpenChange?.(false)}
      />
      <aside
        className={cn(
          "fixed z-10 flex flex-col border-[var(--border)] bg-[var(--surface)] text-[var(--ink)] shadow-2xl overflow-y-auto",
          SIDE_CLASSES[side] || SIDE_CLASSES.right,
          className
        )}
      >
        <button
          type="button"
          aria-label="Close panel"
          onClick={() => onOpenChange?.(false)}
          className="absolute right-4 top-4 inline-flex h-8 w-8 items-center justify-center rounded-lg text-[var(--muted)] hover:bg-[var(--bg)] hover:text-[var(--ink)] cursor-pointer transition-colors"
        >
          <X className="h-4 w-4" />
        </button>
        {children}
      </aside>
    </div>
  );
}

export function SheetContent({ children, className = "" }) {
  return <div className={cn("flex-1 p-5 sm:p-6", className)}>{children}</div>;
}

export function SheetHeader({ children, className = "" }) {
  return <div className={cn("flex flex-col gap-1 pr-8 pb-4 border-b border-[var(--border)]", className)}>{children}</div>;
}

export function SheetTitle({ children, className = "" }) {
  return <h2 className={cn("text-lg font-semibold text-[var(--ink)]", className)}>{children}</h2>;
}

export function SheetDescription({ children, className = "" }) {
  return <p className={cn("text-sm text-muted", className)}>{children}</p>;
}

export default Sheet;
`,
    },
];
