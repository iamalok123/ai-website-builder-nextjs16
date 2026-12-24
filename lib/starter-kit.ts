/**
 * Zephyre starter kit: files every generated React app gets for free.
 *
 * The model is told these exist (see STARTER_KIT_PROMPT) and must import them
 * instead of writing its own. That removes ~3–6k output tokens per new app and
 * a whole class of bugs (hand-written servers, inconsistent primitives).
 *
 * Styling uses the semantic Tailwind v4 tokens every generated /src/index.css
 * defines: background, foreground, card, card-foreground, muted,
 * muted-foreground, accent, accent-foreground, border.
 */

export const STARTER_KIT_VERSION = "2026-12-24.3";

/** Header marker so tooling can recognise unmodified kit files. */
export const KIT_MARKER = "@zephyre-kit";

const UTILS = `import { clsx } from "clsx";
import { twMerge } from "tailwind-merge";

/** Merge Tailwind classes, later classes win. */
export function cn(...inputs) {
  return twMerge(clsx(inputs));
}

/** Format a number as currency (default USD). */
export function formatCurrency(value, currency = "USD", locale) {
  return new Intl.NumberFormat(locale, { style: "currency", currency }).format(Number(value) || 0);
}

/** Format a date-like value, e.g. "Mar 4, 2026". */
export function formatDate(value, options = { month: "short", day: "numeric", year: "numeric" }) {
  const date = value instanceof Date ? value : new Date(value);
  return Number.isNaN(date.getTime()) ? "" : date.toLocaleDateString(undefined, options);
}
`;

const API = `// ${KIT_MARKER} api client
// Talks to the built-in REST server (/server.js). If the server is unreachable
// (for example in a static preview) it transparently falls back to
// localStorage seeded from /src/data/seed.json, so the UI always works.
import seed from "@/data/seed.json";

const STORAGE_PREFIX = "zephyre:";
let useLocal = false;

function readLocal(collection) {
  try {
    const raw = localStorage.getItem(STORAGE_PREFIX + collection);
    if (raw) return JSON.parse(raw);
  } catch {}
  const initial = Array.isArray(seed?.[collection]) ? seed[collection] : [];
  writeLocal(collection, initial);
  return initial;
}

function writeLocal(collection, rows) {
  try {
    localStorage.setItem(STORAGE_PREFIX + collection, JSON.stringify(rows));
  } catch {}
}

function newId() {
  return typeof crypto !== "undefined" && crypto.randomUUID
    ? crypto.randomUUID()
    : Date.now().toString(36) + Math.random().toString(36).slice(2, 8);
}

async function http(method, url, body) {
  const res = await fetch(url, {
    method,
    headers: body ? { "Content-Type": "application/json" } : undefined,
    body: body ? JSON.stringify(body) : undefined,
  });
  if (res.status === 404 && method === "GET" && !/\\/api\\/[^/]+\\/[^/]+/.test(url)) return [];
  if (!res.ok) {
    const err = new Error(\`Request failed: \${res.status}\`);
    err.status = res.status;
    throw err;
  }
  return res.status === 204 ? null : res.json();
}

async function withFallback(remote, local) {
  if (useLocal) return local();
  try {
    return await remote();
  } catch (err) {
    // Network failure or server down: switch to local mode for this session.
    if (!err?.status || err.status >= 500) {
      useLocal = true;
      return local();
    }
    throw err;
  }
}

function query(rows, params = {}) {
  let out = [...rows];
  const { q, sort, order = "asc", limit, ...filters } = params;
  for (const [key, value] of Object.entries(filters)) {
    if (value !== undefined && value !== "" && value !== "all") {
      out = out.filter((row) => String(row[key]) === String(value));
    }
  }
  if (q) {
    const needle = String(q).toLowerCase();
    out = out.filter((row) => JSON.stringify(row).toLowerCase().includes(needle));
  }
  if (sort) {
    out.sort((a, b) => (a[sort] > b[sort] ? 1 : a[sort] < b[sort] ? -1 : 0) * (order === "desc" ? -1 : 1));
  }
  return limit ? out.slice(0, Number(limit)) : out;
}

export const api = {
  /** List a collection. params: { q, sort, order: "asc"|"desc", limit, ...fieldFilters } */
  list(collection, params) {
    const qs = params ? "?" + new URLSearchParams(Object.entries(params).filter(([, v]) => v !== undefined && v !== "")).toString() : "";
    return withFallback(
      () => http("GET", \`/api/\${collection}\${qs}\`),
      () => query(readLocal(collection), params)
    );
  },
  get(collection, id) {
    return withFallback(
      () => http("GET", \`/api/\${collection}/\${encodeURIComponent(id)}\`),
      () => readLocal(collection).find((row) => String(row.id) === String(id)) ?? null
    );
  },
  create(collection, data) {
    return withFallback(
      () => http("POST", \`/api/\${collection}\`, data),
      () => {
        const row = { id: newId(), createdAt: new Date().toISOString(), ...data };
        writeLocal(collection, [row, ...readLocal(collection)]);
        return row;
      }
    );
  },
  update(collection, id, patch) {
    return withFallback(
      () => http("PATCH", \`/api/\${collection}/\${encodeURIComponent(id)}\`, patch),
      () => {
        let updated = null;
        const rows = readLocal(collection).map((row) => {
          if (String(row.id) !== String(id)) return row;
          updated = { ...row, ...patch, updatedAt: new Date().toISOString() };
          return updated;
        });
        writeLocal(collection, rows);
        return updated;
      }
    );
  },
  remove(collection, id) {
    return withFallback(
      () => http("DELETE", \`/api/\${collection}/\${encodeURIComponent(id)}\`),
      () => {
        writeLocal(collection, readLocal(collection).filter((row) => String(row.id) !== String(id)));
        return null;
      }
    );
  },
};
`;

const SEED = `{}
`;

const SERVER = `// ${KIT_MARKER} server
// Generic JSON REST API for every collection in /src/data/seed.json.
//   GET    /api/health
//   GET    /api/:collection?q=&sort=&order=asc|desc&limit=&<field>=<value>
//   GET    /api/:collection/:id
//   POST   /api/:collection          (assigns id + createdAt)
//   PATCH  /api/:collection/:id      (PUT is accepted too)
//   DELETE /api/:collection/:id
// Custom endpoints: create /server.routes.js exporting
//   export function register(app, db) { app.get('/api/stats', ...) }
// where db = { all(collection), get(collection, id), insert(collection, row), update(collection, id, patch), remove(collection, id) }.
import express from "express";
import cors from "cors";
import fs from "node:fs";
import path from "node:path";
import crypto from "node:crypto";

const ROOT = path.dirname(new URL(import.meta.url).pathname);
const DB_FILE = path.join(ROOT, "database.json");
const SEED_FILE = path.join(ROOT, "src", "data", "seed.json");
const PORT = Number(process.env.BACKEND_PORT) || 3001;
const NAME = /^[A-Za-z0-9_-]{1,64}$/;

function readJson(file, fallback) {
  try {
    return JSON.parse(fs.readFileSync(file, "utf8"));
  } catch {
    return fallback;
  }
}

let data = fs.existsSync(DB_FILE) ? readJson(DB_FILE, {}) : readJson(SEED_FILE, {});
if (!data || typeof data !== "object" || Array.isArray(data)) data = {};

let writeTimer = null;
function persist() {
  clearTimeout(writeTimer);
  writeTimer = setTimeout(() => {
    const tmp = DB_FILE + ".tmp";
    fs.writeFile(tmp, JSON.stringify(data, null, 2), (err) => {
      if (!err) fs.rename(tmp, DB_FILE, () => {});
    });
  }, 50);
}

const rows = (collection) => (Array.isArray(data[collection]) ? data[collection] : (data[collection] = []));
const sameId = (a, b) => String(a) === String(b);

export const db = {
  all: (c) => rows(c),
  get: (c, id) => rows(c).find((r) => sameId(r.id, id)) ?? null,
  insert(c, row) {
    const created = { id: crypto.randomUUID(), createdAt: new Date().toISOString(), ...row };
    rows(c).unshift(created);
    persist();
    return created;
  },
  update(c, id, patch) {
    const list = rows(c);
    const i = list.findIndex((r) => sameId(r.id, id));
    if (i === -1) return null;
    list[i] = { ...list[i], ...patch, id: list[i].id, updatedAt: new Date().toISOString() };
    persist();
    return list[i];
  },
  remove(c, id) {
    const list = rows(c);
    const i = list.findIndex((r) => sameId(r.id, id));
    if (i === -1) return false;
    list.splice(i, 1);
    persist();
    return true;
  },
};

const app = express();
app.use(cors());
app.use(express.json({ limit: "1mb" }));

app.get("/api/health", (_req, res) => res.json({ ok: true }));

try {
  const routesFile = path.join(ROOT, "server.routes.js");
  if (fs.existsSync(routesFile)) {
    const mod = await import(routesFile);
    if (typeof mod.register === "function") mod.register(app, db);
  }
} catch (err) {
  console.error("[server] server.routes.js failed to load:", err);
}

app.param("collection", (req, res, next, value) => (NAME.test(value) ? next() : res.status(400).json({ error: "Invalid collection" })));

app.get("/api/:collection", (req, res) => {
  const { q, sort, order = "asc", limit, ...filters } = req.query;
  let out = [...rows(req.params.collection)];
  for (const [key, value] of Object.entries(filters)) {
    if (value !== undefined && value !== "" && value !== "all") out = out.filter((r) => String(r[key]) === String(value));
  }
  if (q) {
    const needle = String(q).toLowerCase();
    out = out.filter((r) => JSON.stringify(r).toLowerCase().includes(needle));
  }
  if (sort) out.sort((a, b) => (a[sort] > b[sort] ? 1 : a[sort] < b[sort] ? -1 : 0) * (order === "desc" ? -1 : 1));
  res.json(limit ? out.slice(0, Number(limit)) : out);
});

app.get("/api/:collection/:id", (req, res) => {
  const row = db.get(req.params.collection, req.params.id);
  return row ? res.json(row) : res.status(404).json({ error: "Not found" });
});

app.post("/api/:collection", (req, res) => {
  if (!req.body || typeof req.body !== "object" || Array.isArray(req.body)) return res.status(400).json({ error: "Expected a JSON object" });
  res.status(201).json(db.insert(req.params.collection, req.body));
});

const patchHandler = (req, res) => {
  const row = db.update(req.params.collection, req.params.id, req.body || {});
  return row ? res.json(row) : res.status(404).json({ error: "Not found" });
};
app.patch("/api/:collection/:id", patchHandler);
app.put("/api/:collection/:id", patchHandler);

app.delete("/api/:collection/:id", (req, res) => (db.remove(req.params.collection, req.params.id) ? res.status(204).end() : res.status(404).json({ error: "Not found" })));

app.listen(PORT, "0.0.0.0", () => console.log(\`[server] API listening on \${PORT}\`));
`;

const BUTTON = `// ${KIT_MARKER} button
import { forwardRef } from "react";
import { cn } from "@/lib/utils";

const variants = {
  default: "bg-accent text-accent-foreground hover:opacity-90",
  primary: "bg-accent text-accent-foreground hover:opacity-90",
  secondary: "bg-muted text-foreground hover:bg-muted/80",
  outline: "border border-border bg-transparent text-foreground hover:bg-muted",
  ghost: "bg-transparent text-foreground hover:bg-muted",
  destructive: "bg-red-600 text-white hover:bg-red-700",
  link: "bg-transparent text-accent underline-offset-4 hover:underline px-0",
};

const sizes = {
  xs: "h-7 px-2 text-xs gap-1",
  sm: "h-8 px-3 text-sm gap-1.5",
  md: "h-10 px-4 text-sm gap-2",
  default: "h-10 px-4 text-sm gap-2",
  lg: "h-12 px-6 text-base gap-2",
  icon: "h-10 w-10 p-0",
};

/** <Button variant="default|primary|secondary|outline|ghost|destructive|link" size="xs|sm|md|lg|icon" /> */
export const Button = forwardRef(function Button({ className, variant = "default", size = "md", type = "button", ...props }, ref) {
  return (
    <button
      ref={ref}
      type={type}
      className={cn(
        "inline-flex items-center justify-center whitespace-nowrap rounded-lg font-medium transition-[colors,opacity,transform] active:scale-[0.98] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent focus-visible:ring-offset-2 focus-visible:ring-offset-background disabled:pointer-events-none disabled:opacity-50",
        variants[variant] ?? variants.default,
        sizes[size] ?? sizes.md,
        className
      )}
      {...props}
    />
  );
});

export default Button;
`;

const CARD = `// ${KIT_MARKER} card
import { cn } from "@/lib/utils";

export function Card({ className, ...props }) {
  return <div className={cn("rounded-xl border border-border bg-card text-card-foreground", className)} {...props} />;
}
export function CardHeader({ className, ...props }) {
  return <div className={cn("flex flex-col gap-1.5 p-5", className)} {...props} />;
}
export function CardTitle({ className, ...props }) {
  return <h3 className={cn("font-display text-lg font-semibold leading-tight", className)} {...props} />;
}
export function CardDescription({ className, ...props }) {
  return <p className={cn("text-sm text-muted-foreground", className)} {...props} />;
}
export function CardContent({ className, ...props }) {
  return <div className={cn("p-5 pt-0", className)} {...props} />;
}
export function CardFooter({ className, ...props }) {
  return <div className={cn("flex items-center gap-2 p-5 pt-0", className)} {...props} />;
}

export default Card;
`;

const BADGE = `// ${KIT_MARKER} badge
import { cn } from "@/lib/utils";

const variants = {
  default: "bg-accent text-accent-foreground",
  secondary: "bg-muted text-foreground",
  outline: "border border-border text-foreground",
  success: "bg-emerald-500/15 text-emerald-700 dark:text-emerald-300",
  warning: "bg-amber-500/15 text-amber-700 dark:text-amber-300",
  danger: "bg-red-500/15 text-red-700 dark:text-red-300",
  destructive: "bg-red-500/15 text-red-700 dark:text-red-300",
  info: "bg-sky-500/15 text-sky-700 dark:text-sky-300",
};

/** <Badge variant="default|secondary|outline|success|warning|danger|destructive|info" /> */
export function Badge({ className, variant = "default", ...props }) {
  return (
    <span
      className={cn("inline-flex items-center gap-1 rounded-md px-2 py-0.5 text-xs font-medium", variants[variant] ?? variants.default, className)}
      {...props}
    />
  );
}

export default Badge;
`;

const INPUT = `// ${KIT_MARKER} input
import { forwardRef } from "react";
import { cn } from "@/lib/utils";

const field =
  "w-full rounded-lg border border-border bg-background px-3 text-base text-foreground sm:text-sm placeholder:text-muted-foreground transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent disabled:cursor-not-allowed disabled:opacity-50";

export const Input = forwardRef(function Input({ className, type = "text", ...props }, ref) {
  return <input ref={ref} type={type} className={cn(field, "h-10", className)} {...props} />;
});

export const Textarea = forwardRef(function Textarea({ className, rows = 4, ...props }, ref) {
  return <textarea ref={ref} rows={rows} className={cn(field, "py-2", className)} {...props} />;
});

export const Select = forwardRef(function Select({ className, children, ...props }, ref) {
  return (
    <select ref={ref} className={cn(field, "h-10 pr-8", className)} {...props}>
      {children}
    </select>
  );
});

export function Label({ className, ...props }) {
  return <label className={cn("text-sm font-medium text-foreground", className)} {...props} />;
}

export default Input;
`;

const DIALOG = `// ${KIT_MARKER} dialog
// Accessible modal (focus trap, Esc to close) built on Radix.
// <Dialog open={open} onOpenChange={setOpen}>
//   <DialogContent title="Edit item" description="Optional">...</DialogContent>
// </Dialog>
import * as DialogPrimitive from "@radix-ui/react-dialog";
import { X } from "lucide-react";
import { cn } from "@/lib/utils";

export const Dialog = DialogPrimitive.Root;
export const DialogTrigger = DialogPrimitive.Trigger;
export const DialogClose = DialogPrimitive.Close;

export function DialogContent({ title, description, className, children, ...props }) {
  return (
    <DialogPrimitive.Portal>
      <DialogPrimitive.Overlay className="fixed inset-0 z-50 bg-black/50 backdrop-blur-sm" />
      <DialogPrimitive.Content
        className={cn(
          "fixed left-1/2 top-1/2 z-50 max-h-[90dvh] w-[calc(100%-2rem)] max-w-lg -translate-x-1/2 -translate-y-1/2 overflow-y-auto rounded-xl border border-border bg-card p-6 text-card-foreground shadow-xl focus:outline-none",
          className
        )}
        {...props}
      >
        {title ? <DialogPrimitive.Title className="pr-8 font-display text-xl font-semibold">{title}</DialogPrimitive.Title> : null}
        {description ? (
          <DialogPrimitive.Description className="mt-1 text-sm text-muted-foreground">{description}</DialogPrimitive.Description>
        ) : (
          <DialogPrimitive.Description className="sr-only">{title || "Dialog"}</DialogPrimitive.Description>
        )}
        <div className={title || description ? "mt-4" : ""}>{children}</div>
        <DialogPrimitive.Close
          className="absolute right-4 top-4 rounded-md p-1 text-muted-foreground transition-colors hover:bg-muted hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent"
          aria-label="Close"
        >
          <X className="h-4 w-4" />
        </DialogPrimitive.Close>
      </DialogPrimitive.Content>
    </DialogPrimitive.Portal>
  );
}

export function DialogHeader({ className, ...props }) {
  return <div className={cn("mb-4 flex flex-col gap-1 pr-8", className)} {...props} />;
}

export function DialogTitle({ className, ...props }) {
  return <DialogPrimitive.Title className={cn("text-lg font-semibold", className)} {...props} />;
}

export function DialogDescription({ className, ...props }) {
  return <DialogPrimitive.Description className={cn("text-sm text-muted-foreground", className)} {...props} />;
}

export function DialogFooter({ className, ...props }) {
  return <div className={cn("mt-6 flex flex-col-reverse gap-2 sm:flex-row sm:justify-end", className)} {...props} />;
}

export default Dialog;
`;

const TABS = `// ${KIT_MARKER} tabs
// <Tabs defaultValue="a"><TabsList><TabsTrigger value="a">A</TabsTrigger></TabsList><TabsContent value="a">...</TabsContent></Tabs>
import * as TabsPrimitive from "@radix-ui/react-tabs";
import { cn } from "@/lib/utils";

export const Tabs = TabsPrimitive.Root;

export function TabsList({ className, ...props }) {
  return <TabsPrimitive.List className={cn("inline-flex max-w-full items-center gap-1 overflow-x-auto rounded-lg bg-muted p-1", className)} {...props} />;
}

export function TabsTrigger({ className, ...props }) {
  return (
    <TabsPrimitive.Trigger
      className={cn(
        "shrink-0 whitespace-nowrap rounded-md px-3 py-1.5 text-sm font-medium text-muted-foreground transition-colors hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent data-[state=active]:bg-background data-[state=active]:text-foreground data-[state=active]:shadow-sm",
        className
      )}
      {...props}
    />
  );
}

export function TabsContent({ className, ...props }) {
  return <TabsPrimitive.Content className={cn("mt-4 focus-visible:outline-none", className)} {...props} />;
}

export default Tabs;
`;

const TOAST = `// ${KIT_MARKER} toast
// Render <Toaster /> once (e.g. at the end of App), then call
// toast("Saved"), toast.success("Added to cart"), toast.error("Could not save").
import { useSyncExternalStore } from "react";
import { CheckCircle2, CircleAlert, Info, X } from "lucide-react";
import { cn } from "@/lib/utils";

let items = [];
const listeners = new Set();
const emit = () => listeners.forEach((fn) => fn());

function dismiss(id) {
  items = items.filter((t) => t.id !== id);
  emit();
}

export function toast(message, { variant = "default", duration = 3200 } = {}) {
  const id = Math.random().toString(36).slice(2);
  items = [...items.slice(-3), { id, message, variant }];
  emit();
  if (duration > 0) setTimeout(() => dismiss(id), duration);
  return id;
}
toast.success = (message, opts) => toast(message, { ...opts, variant: "success" });
toast.error = (message, opts) => toast(message, { ...opts, variant: "error" });
toast.info = (message, opts) => toast(message, { ...opts, variant: "default" });
toast.dismiss = dismiss;

const icons = { success: CheckCircle2, error: CircleAlert, default: Info };
const subscribe = (fn) => {
  listeners.add(fn);
  return () => listeners.delete(fn);
};

export function Toaster() {
  const list = useSyncExternalStore(subscribe, () => items, () => items);
  return (
    <div aria-live="polite" className="pointer-events-none fixed inset-x-0 bottom-4 z-[100] flex flex-col items-center gap-2 px-4 sm:inset-x-auto sm:right-4 sm:items-end">
      {list.map((t) => {
        const Icon = icons[t.variant] ?? icons.default;
        return (
          <div
            key={t.id}
            role="status"
            className={cn(
              "pointer-events-auto flex w-full max-w-sm items-center gap-3 rounded-lg border border-border bg-card px-4 py-3 text-sm text-card-foreground shadow-lg",
              t.variant === "error" && "border-red-500/40",
              t.variant === "success" && "border-emerald-500/40"
            )}
          >
            <Icon className={cn("h-4 w-4 shrink-0", t.variant === "error" ? "text-red-500" : t.variant === "success" ? "text-emerald-500" : "text-accent")} />
            <span className="min-w-0 flex-1">{t.message}</span>
            <button type="button" onClick={() => dismiss(t.id)} className="rounded p-0.5 text-muted-foreground hover:text-foreground" aria-label="Dismiss">
              <X className="h-3.5 w-3.5" />
            </button>
          </div>
        );
      })}
    </div>
  );
}

export default toast;
`;

const THEME = `// ${KIT_MARKER} theme
// <ThemeToggle /> button, or const { theme, toggleTheme } = useTheme().
// Persists the choice and follows the OS setting until the user picks one.
import { useEffect, useState } from "react";
import { Moon, Sun } from "lucide-react";
import { cn } from "@/lib/utils";

const KEY = "zephyre-theme";

function initialTheme(defaultTheme) {
  if (typeof window === "undefined") return defaultTheme;
  const saved = localStorage.getItem(KEY);
  if (saved === "light" || saved === "dark") return saved;
  if (defaultTheme) return defaultTheme;
  return window.matchMedia?.("(prefers-color-scheme: dark)").matches ? "dark" : "light";
}

export function useTheme(defaultTheme) {
  const [theme, setTheme] = useState(() => initialTheme(defaultTheme));
  useEffect(() => {
    const root = document.documentElement;
    root.classList.toggle("dark", theme === "dark");
    root.style.colorScheme = theme;
  }, [theme]);
  const toggleTheme = () =>
    setTheme((prev) => {
      const next = prev === "dark" ? "light" : "dark";
      try {
        localStorage.setItem(KEY, next);
      } catch {}
      return next;
    });
  return { theme, setTheme, toggleTheme };
}

export function ThemeToggle({ className, defaultTheme }) {
  const { theme, toggleTheme } = useTheme(defaultTheme);
  const Icon = theme === "dark" ? Sun : Moon;
  return (
    <button
      type="button"
      onClick={toggleTheme}
      aria-label={theme === "dark" ? "Switch to light mode" : "Switch to dark mode"}
      className={cn(
        "inline-flex h-10 w-10 items-center justify-center rounded-lg border border-border text-foreground transition-colors hover:bg-muted focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent",
        className
      )}
    >
      <Icon className="h-4 w-4" />
    </button>
  );
}

export default ThemeToggle;
`;

const ROUTER = `// ${KIT_MARKER} router
// Pages with real addresses: #/ , #/recipes , #/recipes/42?tab=method
//   const { segments, query } = useRoute();   // ["recipes", "42"], { tab: "method" }
//   <Link to="/recipes/42">Open</Link>        navigate("/recipes")
// Plain anchors such as <a href="#pricing"> still scroll within the page.
import { useSyncExternalStore } from "react";

const listeners = new Set();
let current = "/";

function readHash() {
  const hash = window.location.hash;
  if (hash === "" || hash === "#") current = "/";
  else if (hash.startsWith("#/")) current = hash.slice(1);
  return current;
}

if (typeof window !== "undefined") {
  readHash();
  window.addEventListener("hashchange", () => {
    const before = current.split("?")[0];
    if (readHash().split("?")[0] !== before) window.scrollTo(0, 0);
    listeners.forEach((fn) => fn());
  });
}

const subscribe = (fn) => {
  listeners.add(fn);
  return () => listeners.delete(fn);
};

const decode = (part) => {
  try {
    return decodeURIComponent(part);
  } catch {
    return part;
  }
};

export function navigate(to) {
  window.location.hash = to;
}

export function useRoute() {
  const full = useSyncExternalStore(subscribe, () => current, () => "/");
  const [path, search = ""] = full.split("?");
  return {
    path,
    segments: path.split("/").filter(Boolean).map(decode),
    query: Object.fromEntries(new URLSearchParams(search)),
    navigate,
  };
}

/** Marks itself aria-current="page" when its page, or a page under it, is open. */
export function Link({ to, children, ...props }) {
  const { path } = useRoute();
  if (to.startsWith("#") || /^[a-z]+:/i.test(to)) {
    return (
      <a href={to} {...props}>
        {children}
      </a>
    );
  }
  const target = to.split("?")[0];
  const active = path === target || (target !== "/" && path.startsWith(target + "/"));
  return (
    <a href={"#" + to} aria-current={active ? "page" : undefined} {...props}>
      {children}
    </a>
  );
}
`;

const PHOTO = `// ${KIT_MARKER} photo
// <Photo src={recipe.image} alt="Prawn spaghetti in a pan" className="aspect-[3/2]" sizes="(min-width: 1024px) 33vw, 100vw" />
// Reserves its space, loads a fitting size and turns into a quiet tile if the picture fails.
import { useState } from "react";
import { cn } from "@/lib/utils";

const WIDTHS = [480, 800, 1200, 1800];

function sized(src, width) {
  const url = new URL(src);
  url.searchParams.set("w", String(width));
  url.searchParams.set("auto", "format");
  url.searchParams.set("fit", "crop");
  url.searchParams.set("q", "78");
  return url.toString();
}

export function Photo({ src, alt = "", className, imgClassName, sizes = "100vw", priority = false, ...props }) {
  const [failedSrc, setFailedSrc] = useState(null);
  const resizable = typeof src === "string" && src.startsWith("https://images.unsplash.com/");
  const show = Boolean(src) && failedSrc !== src;
  return (
    <div className={cn("relative aspect-[4/3] w-full overflow-hidden bg-muted", className)} {...props}>
      {show ? (
        <img
          src={resizable ? sized(src, 1200) : src}
          srcSet={resizable ? WIDTHS.map((w) => sized(src, w) + " " + w + "w").join(", ") : undefined}
          sizes={resizable ? sizes : undefined}
          alt={alt}
          loading={priority ? "eager" : "lazy"}
          fetchPriority={priority ? "high" : undefined}
          decoding="async"
          onError={() => setFailedSrc(src)}
          className={cn("absolute inset-0 h-full w-full object-cover", imgClassName)}
        />
      ) : alt ? (
        <span className="absolute inset-0 grid place-items-center p-4 text-center text-sm text-muted-foreground">{alt}</span>
      ) : null}
    </div>
  );
}

export default Photo;
`;

/** Paths are canonical workspace paths. */
export const STARTER_KIT_FILES: Record<string, string> = {
    "/src/lib/utils.js": UTILS,
    "/src/lib/api.js": API,
    "/src/lib/router.jsx": ROUTER,
    "/src/data/seed.json": SEED,
    "/server.js": SERVER,
    "/src/components/ui/button.jsx": BUTTON,
    "/src/components/ui/card.jsx": CARD,
    "/src/components/ui/badge.jsx": BADGE,
    "/src/components/ui/input.jsx": INPUT,
    "/src/components/ui/dialog.jsx": DIALOG,
    "/src/components/ui/tabs.jsx": TABS,
    "/src/components/ui/toast.jsx": TOAST,
    "/src/components/ui/theme-toggle.jsx": THEME,
    "/src/components/ui/photo.jsx": PHOTO,
};

/** npm packages the kit imports (all pre-installed in the E2B template). */
export const STARTER_KIT_DEPENDENCIES: Record<string, string> = {
    clsx: "^2.1.1",
    "tailwind-merge": "^3.0.0",
    "lucide-react": "^1.16.0",
    "@radix-ui/react-dialog": "^1.1.0",
    "@radix-ui/react-tabs": "^1.1.0",
    express: "^4.21.2",
    cors: "^2.8.5",
};

/** Paths the model may overwrite (they are app-specific by design). */
export const KIT_OVERRIDABLE_PATHS = new Set(["/src/data/seed.json"]);

/**
 * Adds kit files that are missing. For a brand-new app every kit file is added;
 * for an existing workspace only kit files that some file imports are added,
 * so legacy projects are never altered unexpectedly.
 */
export function ensureStarterKitFiles(
    files: Record<string, { code: string }>,
    options: { isNewApp: boolean }
): { files: Record<string, { code: string }>; added: string[] } {
    const out = { ...files };
    const added: string[] = [];
    const allCode = Object.values(files)
        .map((f) => f?.code ?? "")
        .join("\n");

    for (const [path, code] of Object.entries(STARTER_KIT_FILES)) {
        if (out[path]) continue;
        // Legacy projects may already have a capitalised primitive (Button.jsx) or a custom server.
        if (path === "/server.js" && (out["/server.cjs"] || !options.isNewApp)) continue;
        const importKey = path.replace(/^\/src\//, "").replace(/\.(jsx?|json)$/, "");
        const isImported =
            allCode.includes(`@/${importKey}`) ||
            (path === "/src/data/seed.json" && allCode.includes("@/lib/api"));
        if (options.isNewApp || isImported) {
            out[path] = { code };
            added.push(path);
        }
    }
    return { files: out, added };
}

/** Compact description of the kit for the system prompt. */
export const STARTER_KIT_PROMPT = `PRE-INSTALLED STARTER KIT. These files ALREADY EXIST in the project: ${Object.keys(STARTER_KIT_FILES).filter((p) => p !== "/src/data/seed.json").join(", ")}. Import them; never output <file> blocks for them (re-emitted copies are discarded):
- "@/lib/utils": cn(...classes), formatCurrency(value, currency?), formatDate(value, options?)
- "@/components/ui/button": Button — props variant="default|primary|secondary|outline|ghost|destructive|link", size="xs|sm|md|lg|icon"
- "@/components/ui/card": Card, CardHeader, CardTitle, CardDescription, CardContent, CardFooter
- "@/components/ui/badge": Badge — variant="default|secondary|outline|success|warning|danger|info"
- "@/components/ui/input": Input, Textarea, Select (native <select>), Label
- "@/components/ui/dialog": Dialog (open, onOpenChange), DialogTrigger, DialogClose, DialogContent (title, description props), DialogHeader, DialogTitle, DialogDescription, DialogFooter
- "@/components/ui/tabs": Tabs, TabsList, TabsTrigger, TabsContent
- "@/components/ui/toast": toast("msg"), toast.success(), toast.error(); render <Toaster /> once in App
- "@/components/ui/theme-toggle": ThemeToggle (Sun/Moon button, persists choice; prop defaultTheme="light|dark"), useTheme()
- "@/components/ui/photo": Photo — props src, alt, className (set the shape here, e.g. "aspect-[3/2]" or "h-full"), imgClassName, sizes, priority (hero only). Handles lazy loading, sizes and failures; never write <img> for photos.
- "@/lib/router": useRoute() -> { path, segments, query, navigate }, navigate("/path"), Link (props to, className; sets aria-current="page"). Hash based, so Back, reload and shared links work.
- "@/lib/api": api.list(collection, {q, sort, order, limit, ...filters}), api.get(collection, id), api.create(collection, data), api.update(collection, id, patch), api.remove(collection, id). Returns promises. Works with or without the backend (falls back to localStorage).
- /server.js: generic REST server for every collection in /src/data/seed.json (GET/POST /api/:collection, GET/PATCH/DELETE /api/:collection/:id). Never write /server.js. Only if the app truly needs a custom endpoint (e.g. aggregated stats), write /server.routes.js exporting register(app, db) where db has all/get/insert/update/remove(collection, ...).
- /src/data/seed.json: YOU write this when the app has data: { "<collection>": [ { "id": "...", ... }, ... ] }. Use it for persistent records (products, tasks, posts...). Import it directly only for static content.
The "@/..." alias maps to /src. Styling tokens available as Tailwind classes: bg-background, text-foreground, bg-card, text-card-foreground, bg-muted, text-muted-foreground, bg-accent, text-accent-foreground, border-border (you define their values in /src/index.css). The rounded-* classes follow the --radius-* values you set there, so the kit takes on the shape of your design.`;
