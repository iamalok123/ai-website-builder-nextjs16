# 🚀 AI Website Builder - Next.js 16 & React 19

![Next.js](https://img.shields.io/badge/Next.js-16.2.10-black?style=for-the-badge&logo=next.js)
![React](https://img.shields.io/badge/React-19.2.4-blue?style=for-the-badge&logo=react)
![Node.js](https://img.shields.io/badge/Node.js-22.24.0-339933?style=for-the-badge&logo=node.js)
![E2B Sandbox](https://img.shields.io/badge/E2B-Cloud_MicroVM_Sandbox-orange?style=for-the-badge)
![CodeMirror](https://img.shields.io/badge/CodeMirror-v6-black?style=for-the-badge)
![Vitest](https://img.shields.io/badge/Vitest-Verified_Suite-brightgreen?style=for-the-badge)
![Playwright](https://img.shields.io/badge/Playwright-E2E_Verified-45ba4b?style=for-the-badge)
![Prisma](https://img.shields.io/badge/Prisma-7.8.0-1B222D?style=for-the-badge&logo=prisma)
![TailwindCSS](https://img.shields.io/badge/Tailwind-v4-38B2AC?style=for-the-badge&logo=tailwind-css)
![Google Gemini](https://img.shields.io/badge/Google_Gemini-4_Hydrogen_%2F_3.8_Flash-4285F4?style=for-the-badge&logo=google)
![Arcjet Security](https://img.shields.io/badge/Arcjet-Shield_%26_Bot_Protection-red?style=for-the-badge)
![Render](https://img.shields.io/badge/Render-Deployed-46E3B7?style=for-the-badge&logo=render)

A full-stack, enterprise-grade AI Web Application & Component Builder powered by **Next.js 16 (App Router)**, **React 19**, and **Google Gemini (`@google/genai` v2.12.0)**. The platform transforms natural language prompts, live web/URL references, Pro deep-research briefs, and multimodal attachments into production-ready React/Vite/Express/Python applications with real-time SSE AI thought streaming, native Gemini function-calling edits, in-browser CodeMirror 6 editing, and live cloud execution inside **E2B Firecracker MicroVMs**.

---

## 🌟 What's New in Recent Updates

- 🎨 **Design Intelligence Layer (`lib/design-architect.ts`, `lib/design-registry/`, `lib/design-validator.ts`):** Plans bespoke domain palettes (`--bg`, `--surface`, `--ink`, `--accent`, `--border`), dynamic Google Font pairings, and non-generic section rhythms via fast structured planning before primary `gemini-4-hydrogen` generation, ships curated React 19 UI/Motion primitives (`Button`, `Card`, `Dialog`, `Tabs`, `Sheet`, `BentoGrid`, `Marquee`, `AnimatedNumberTicker`, `SpotlightCard`, `FloatingNavbar`), and deterministically hydrates missing registry components + `@/` aliases before Babel AST checks.
- ✨ **On-Demand Visual QA & Polish UI (`POST /api/visual-audit`):** Captures `1440×900` desktop and `375×812` mobile screenshots plus DOM overflow/broken-image telemetry directly inside the E2B microVM (Playwright + headless Chromium), inspects visual polish with Gemini Vision, and routes any detected layout defects through `/api/improve` `patch_file` SSE streaming.
- 🧩 **SOLID Modular AI Pipeline & Native `@google/genai` Agent:** Unified `/api/gen-ai-code`, `/api/improve`, and `/api/research` around shared request schema validation (`lib/ai-request-schema.ts`), route security & atomic credit locking (`lib/ai-route-guard.ts`), and post-generation verification + Postgres snapshot commits (`lib/generation-pipeline.ts`). Replaced `@cline/sdk` with native `@google/genai` multi-turn function calling (`ai.chats.create` + `chat.sendMessageStream` supporting `read_file`, `search_files`, `patch_file`, `update_file`, and `done_improving`), Tailwind v4 rules, and selective large-workspace context loading.
- 🌐 **Live Web Grounding, URL Context & Pro Deep Research (`/api/research`):** Added user-selectable **Search** (`googleSearch` + SSRF-safe `urlContext` for pasted URLs) with automatic tool-compatibility fallback, plus Pro **Research** powered by `@google/genai` background Interactions (`ai.interactions.create`/`get`/`cancel`) with a grounded Search fallback.
- 🖼️ **Broken Media Link Healer (`lib/media-resolver.ts`):** Automatically validates generated `images.unsplash.com` URLs concurrently after generation/improvement and replaces broken 404 URLs with verified category imagery.
- ⚡ **Speculative Parallel E2B MicroVM Pre-Warming:** Starts warming an E2B template container (`action: "warm"`) in parallel while initial Gemini code streams, cutting cold-start preview wait time and cleaning up aborted warm containers automatically.
- 🛡️ **Render Free 512 MB RAM Protection & Trimmed Prompt Tokens:** Restricted binary `inlineData` loading strictly to the active latest user turn (`12 MB` budget) so multi-turn follow-ups never re-buffer historical attachments in Node RAM, and removed unused `/README.md` generation instructions from default system prompts.
- 🧩 **Modular Multi-File Architecture:** Enforces canonical `/src/` project structures (`/src/App.jsx`, `/src/components/`, `/src/components/ui/`, `/src/hooks/`, `/src/lib/utils.js`, `/server.js`) with auto-scaffolding of Vite/Tailwind configurations and compressed versioned workspace snapshots for instant revert.
- 📎 **Multi-Format Attachment Engine & Categorized Plus Menu:** Supports Photos & Mockups (`image/*`), PDF Specifications (`.pdf`), Data & Schemas (`.json`, `.csv`, `.tsv`), and Code & Components via Supabase Storage (`10 MB` per-file ceiling, `5` files max, executable blacklist).
- 🔄 **Zero-Loss Client Handoff & Workspace Persistence:** Uses `sessionStorage` (`zephyre_pending_project`) for initial prompt + attachment handoff, decoupled DB commits across mobile disconnects, optimistic workspace version concurrency checks, and automatic AST syntax self-healing (`@babel/parser` + Gemini repair pass).
- 🛡️ **Resilient Multi-Stage JSON Stream Parser:** Eliminated "AI returned invalid JSON" errors via forced `responseMimeType: "application/json"`, thinking chunk isolation, control character sanitization, automatic closing of truncated JSON objects/arrays, and regex fallback file extraction.
- 🩺 **One-Click Live Error Bridge & Floating Recovery Bar:** Real-time interception of Vite React Babel compile overlays and iframe runtime exceptions. Parses error messages, pinpoints affected lines, scans the connected dependency graph, and presents a 1-click "Fix with AI" floating recovery bar for instant automated repairs.
- 🔍 **Explorer Code Search & VS Code-Style Iconography:** Lovable-grade file tree search with real-time substring filtering, auto-expanding folder navigation, collapse/expand all toggles, and rich VS Code-style color-coded file extension icons.
- 🧹 **E2B MicroVM Stability & Concurrency Auto-Pruning:** Implemented automated background pruning (`pruneStaleSandboxes`) to defend against E2B's 20-container concurrency rate limits, coupled with crash-proof zero-dependency file-based persistence (`database.json` + `sqlite-shim.js`).
- 🚀 **Full-Stack MicroVM Architecture with Crash-Proof File Database:** Enabled full-stack website generation running both frontend (React 19 on port 3000) and backend (Express on port 3001) in isolated E2B microVMs. Pre-configured Vite reverse proxy (`/api/*` ──► `http://127.0.0.1:3001`), universal zero-dependency file-based persistent storage (`./database.json` and `./sqlite-shim.js`), automatic import sanitization for Node 20 microVM runtime compatibility, and optimistic UI updates for instant perceived responsiveness.
- 📱 **Mobile Resilience, Heartbeat Pings & Proxy Buffering Fix:** Added `"X-Accel-Buffering": "no"` to disable reverse proxy buffering on Render, coupled with 2.5-second SSE keepalive heartbeats (`: keepalive\n\n`) preventing mobile cellular carrier drops.
- 💾 **Unconditional Server-Side Database Persistence:** Decoupled database commits from client socket lifecycles, ensuring completed AI-generated applications are always saved to PostgreSQL even if a mobile device dims or encounters network jitter. Fixed Prisma compound unique indexing (`id_userId`).
- 📲 **Mobile View Auto-Transition & Responsive Chat Polish:** Automatically shifts mobile view from chat to preview upon `done`. Polished chat layout with pure white header titles, hidden scrollbars (`no-scrollbar`) with smooth scrolling, aligned header heights, and desktop collapsible panel toggle.
- ☁️ **E2B Cloud MicroVM Sandbox Architecture:** Isolated Firecracker microVMs powered by `e2b` (`^2.62.0`), running real Node.js, full-stack Vite servers, or Python FastAPI apps with authenticated reverse proxying (`/api/sandbox/proxy`) and live HTTPS preview URLs.
- 🖤 **High-Performance Pure Black CodeMirror 6 Editor:** Replaced the plain textarea with `@uiw/react-codemirror`, featuring a custom pure black theme (`#000000`), vivid neon syntax highlighting, bracket matching, auto-closing quotes/brackets, code folding, built-in search/replace (`Ctrl+F`), cursor Ln/Col stats, and auto-save sandbox sync badges.
- ⚡ **Debounced MicroVM Sync & Vite HMR Dual-Mirroring:** 300ms debounced file synchronization with `queueMicrotask` decoupling to avoid network saturation, immediate flush on tab switch to Preview, and automatic dual-mirroring of `App.jsx` across root and `src/` so Vite HMR updates in real time. Backend edits automatically hot-reload Express without microVM reboots.
- 🌐 **Unified Browser Omnibar Header:** Consolidated redundant controls into a single browser header toolbar with centered address pill, clipboard URL copy, instant iframe cache-busting reload (`?_t=Date.now()`), responsive viewport toggles (Desktop/Tablet/Mobile), popout window, and ZIP export via JSZip.
- 🎨 **Responsive Hexagon Background & Multi-Device Glow:** Enhanced `HexagonBackground` with dynamic responsive sizing (`42px` mobile, `52px` tablet, `60px` desktop) using `useSyncExternalStore`, mobile touch-drag coordinate tracking, scale popping (`scale-105`), and viewport clipping (`overflow-x-clip`) preventing horizontal shift.
- 🧪 **Vitest & Playwright Verification Suite:** Comprehensive automated tests across unit, integration, API route ownership, security/SSRF guards, E2B sandbox lifecycle, AI parser resilience, and headless Chromium E2E smoke tests.
- 🛡️ **Guarded Atomic Credit Ledger & Stream Abort Protection:** Switched credit deductions to conditional Prisma transactions (`credits >= CREDIT_COST`) to prevent race-condition negative balances. Added client abort detection (`isClosed`) so interrupted or cancelled generations never deduct credits or commit partial files.
- 🔄 **Self-Healing User Provisioning:** Integrated automated `checkUser()` sync fallbacks across all project and workspace server actions, guaranteeing seamless auto-provisioning and concurrent sign-up handling without unexpected redirects.
- 🔌 **Global Prisma Pool Hardening:** Cached Prisma Client instance on `globalThis` across all environments (including production Node runtime on Render) to prevent connection pool exhaustion during chunk evaluation.

---

## ✨ Key Features

### 🧠 Real-Time AI Code Generation & Streaming
- **SSE Stream Processing:** Streams response thought labels, status steps, and live code patches over Server-Sent Events with 2.5s keepalive heartbeats and `"X-Accel-Buffering": "no"`.
- **Native Gemini Iterative Improve Agent:** Refines generated apps through follow-up prompts, selective large-repo inspection, or 1-click error recovery using `@google/genai` `ai.chats.create` tool calling (`read_file`, `search_files`, `patch_file`, `update_file`, `done_improving`).
- **Web Search, URL Context & Pro Deep Research:** Optional Google Search & SSRF-guarded URL grounding during generation/improvements, plus background Deep Research briefs (`/api/research`) for Pro users.
- **NPM Hallucination Shield, AST Self-Healing & Media Repair:** Validates packages against `registry.npmjs.org`, repairs syntax errors via `@babel/parser` + Gemini, and replaces confirmed 404 Unsplash URLs automatically.

### 💻 Cloud MicroVM Sandbox & CodeMirror 6 Editor
- **E2B MicroVM Execution:** Executes generated React 19, Tailwind CSS, and Vite 6 applications inside isolated Firecracker Linux microVMs running on port 3000.
- **Zero Local Setup:** Instant visual feedback with live HTTPS public URLs and WebSocket HMR.
- **CodeMirror 6 IDE:** Full-featured pure black IDE with line numbers, active line highlighting, bracket matching, code folding, search & replace, and breadcrumbs.
- **Bi-Directional Code Synchronization:** Automatic 300ms debounced sync from the editor to the active cloud sandbox, with 3000ms debounced persistence to PostgreSQL.

### 🔐 Authentication & Atomic Credit Economy
- **Sign-in:** Google, or name, email and password, through Better Auth with sessions in Postgres. One email address is one account whichever way it is used (`lib/auth/shared-account.ts`). With Gmail set up, new addresses are confirmed by email and passwords can be reset by email. Without it, Google does both. The build stops when Google sign-in isn't set up.
- **Credits:** A new site costs 10, a polish 5, a change 4 and an error fix 2. Credits are reserved when a run starts, kept when it saves, and returned when it fails or is stopped. Every movement is a row in an append-only history.
- **Plans:** Free (100 credits a month), Standard (500) and Pro (1,500). `lib/plans/entitlements.ts` is the one place that says what each plan includes. The server enforces it and the pricing page reads from it.
- **Payments:** Stripe Checkout and customer portal, in test mode only. Credit packs never expire.

### 🛡️ Enterprise-Grade Security
- **Arcjet Security Engine:** Integrated `@arcjet/next` to block bot pings, mitigate AI prompt injection attacks, and shield against malicious rate abuse.
- **Server Action Protection:** Authenticated user session checks and row-level workspace ownership enforcement across all Server Actions.

---

## 🏗️ Architecture & Data Flow

```mermaid
graph TD
    User([User Browser]) -->|HTTP / SSE Request| NextApp[Next.js 16 App Router]
    NextApp -->|Session Auth| Auth[Better Auth]
    NextApp -->|Bot & Threat Check| Arcjet[Arcjet Security Engine]
    NextApp -->|Stream Prompt & History| Gemini[Google Gemini 4 Hydrogen / 3.8 Flash]
    NextApp -->|Validate NPM Packages| NPMRegistry[NPM Registry API]
    NextApp -->|Atomic Transaction| Prisma[Prisma 7 ORM]
    Prisma -->|PostgreSQL| Supabase[(Supabase DB)]
    NextApp -->|Launch / Sync Files| E2B[E2B Cloud MicroVM]
    E2B -->|Port 3000 HTTPS Proxy| User
```

---

## 🛠️ Tech Stack & Core Dependencies

| Layer | Technology | Version | Purpose |
| :--- | :--- | :--- | :--- |
| **Framework** | Next.js | `16.2.10` | App Router, Server Actions, Dynamic Streaming |
| **Frontend Library** | React / React DOM | `19.2.4` | React Concurrent Features & Hooks |
| **Runtime Engine** | Node.js | `>=22.19.0 <25.0.0` | Node 22 LTS (`22.24.0` in `.node-version`) |
| **AI Model & SDK** | Google GenAI (`@google/genai`) | `^2.12.0` | Streaming generation, native chat tool-calling, Web Search/URL tools, Interactions |
| **Cloud Sandbox** | E2B (`e2b`) | `^2.62.0` | Pre-warmed Firecracker microVM execution & proxy |
| **Code Editor** | CodeMirror 6 (`@uiw/react-codemirror`) | `^4.25.12` | Pure black IDE editor with multi-language syntax highlighting |
| **Testing Suite** | Vitest / Playwright | `^5.0.5` / `^1.65.2` | Unit/integration specs & Chromium E2E smoke tests |
| **Database & ORM** | Prisma / Supabase | `^7.8.0` / `^2.110.6` | PostgreSQL relational database, snapshots & storage |
| **Authentication** | Better Auth | `1.7.32` | Google, email and password |
| **Payments** | Stripe (test mode) | `23.4.0` | Plans, credit packs, customer portal |
| **Security Shield** | Arcjet (`@arcjet/next`) | `^1.8.0` | Bot detection, rate-limiting & Zod schema validation |
| **Styling** | Tailwind CSS v4 | `^4` | CSS-first utility styling (`@import "tailwindcss";`) |

---

## 📁 Project Directory Structure

```text
ai_website_builder_nextjs_16/
├── actions/                         # Server Actions (Database mutations & queries)
│   ├── projects.ts                  # Fetching, listing, and deleting user projects (with auto-provisioning)
│   ├── user.ts                      # Asynchronous credit & subscription plan retrieval
│   └── workspace.ts                 # Workspace retrieval and file update mutations
├── app/                             # Next.js 16 App Router Entry Point
│   ├── (auth)/                      # Sign in, sign up and password reset
│   │   ├── sign-in/[[...sign-in]]/  # Sign-in route handlers
│   │   └── sign-up/[[...sign-up]]/  # Sign-up route handlers
│   ├── (main)/                      # Main Application Area
│   │   └── projects/                # Dashboard listing user saved workspaces
│   │       ├── loading.tsx          # Project grid skeleton loading handler
│   │       └── page.tsx             # User projects grid page
│   ├── workspace/                   # AI Workspace page (`/workspace?id=...`)
│   │   ├── error.tsx                # Workspace error boundary
│   │   ├── loading.tsx              # Instant workspace loading state
│   │   └── page.tsx                 # Workspace main layout view
│   ├── api/                         # SSE & Utility API Route Handlers
│   │   ├── gen-ai-code/             # SSE endpoint for initial/follow-up workspace generation
│   │   ├── improve/                 # SSE endpoint for native Gemini tool-calling edits
│   │   ├── research/                # Pro background Deep Research Interactions API
│   │   ├── sandbox/                 # E2B Cloud MicroVM lifecycle (`warm`, `start`, `sync`, `proxy`)
│   │   ├── webhooks/stripe/         # Signature-verified Stripe events
│   │   ├── workspace/[id]/          # Workspace recovery polling endpoint
│   │   └── health/                  # Healthcheck endpoint for Render / Uptime monitoring
│   ├── globals.css                  # Global styles & custom animations
│   ├── layout.tsx                   # Root layout, theme and sign-in providers
│   ├── not-found.tsx                # Custom 404 page
│   └── page.tsx                     # Landing page with demo preview & marquee suggestions
├── components/                      # Reusable UI Components
│   ├── AttachmentPlusMenu.tsx       # Categorized plus menu for Photos, Docs, Data, Code & All Files
│   ├── ChatPanel.tsx                # AI Chat interface, thought chunks, and desktop collapse toggle
│   ├── CodePanel.tsx                # Browser omnibar, CodeMirror 6, live error bridge & preview frame
│   ├── Header.tsx                   # Main navigation header (non-blocking)
│   ├── MobileHeaderMenu.tsx         # Mobile drawer menu navigation with lazy credit sync
│   ├── ProjectCard.tsx              # Project preview card with action triggers
│   ├── UserCreditBadge.tsx          # Asynchronous client credit badge with pricing modal
│   ├── WorkspaceClient.tsx          # Client state wrapper for Chat & Code panels & error recovery
│   ├── editor/                      # CodeMirror 6 Editor Components
│   │   ├── CodeMirrorEditor.tsx     # Pure black IDE editor with live stats & copy triggers
│   │   └── editor-theme.ts          # Custom high-contrast syntax highlighting & language resolvers
│   ├── theme-provider.tsx           # Dark/light theme provider wrapper
│   └── ui/                          # Primitive UI components (Shadcn / Base UI)
├── lib/                             # Core Utilities, AI Pipeline & Configuration
│   ├── ai-json-parser.ts            # Resilient JSON parser, auto-closer, sanitizer & file canonicalizer
│   ├── ai-prompts.ts                # System prompts (React/Vite, Python/FastAPI, Improve, AST repair)
│   ├── ai-request-schema.ts         # Zod API request schemas, 16MB cap & SSRF-safe URL extraction
│   ├── ai-route-guard.ts            # Unified Arcjet checks
│   ├── arcjet.ts                    # Arcjet security rules configuration
│   ├── auth/                        # Sign-in: methods, sessions, return addresses
│   ├── billing/                     # Stripe: checkout, webhooks, refunds, daily check
│   ├── credits/                     # Balances, reservations, grants, AI usage records
│   ├── email/                       # Templates and Gmail API sending
│   ├── plans/                       # Prices, what each plan includes, server-side gates
│   ├── deep-research.ts             # Deep Research prompt/multimodal/steps/citations helpers
│   ├── e2b-client.ts                # E2B microVM lifecycle, prewarm, pruning & sync engine
│   ├── e2b.ts                       # E2B helper barrel & script builders
│   ├── file-attachments.ts          # Multi-format attachment guardrails, blacklist & payload builders
│   ├── gemini-client.ts             # Gemini streaming/unary fallback & native function-calling agent
│   ├── generation-pipeline.ts       # NPM validation, AST self-healing, DB save & snapshot commits
│   ├── media-resolver.ts            # Concurrent Unsplash 404 detector & verified URL replacement
│   ├── prisma.ts                    # Prisma Client instance with universal globalThis caching
│   └── workspace-persistence.ts     # Message hydration & compressed snapshot storage
├── prisma/                          # Database Modeling & Migrations
│   └── schema.prisma                # Relational User, Workspace, Message, Snapshot & Webhook schemas
├── proxy.ts                         # Next.js 16 Proxy guard (sign-in + Arcjet bot/shield)
├── render.yaml                      # Render deployment blueprint (384MB heap cap & env vars)
├── tests/                           # Vitest & Playwright Verification Suite
│   ├── ai/                          # AI parser, fallback, patch engine, prompts, Zod & media tests
│   ├── api/                         # Route ownership, sandbox & health tests
│   ├── code-panel/                  # Preview & error-bridge helper tests
│   ├── database/                    # Workspace schema & project action tests
│   ├── e2b/                         # E2B cloud microVM lifecycle & scaffolding tests
│   ├── e2e/                         # Playwright headless Chromium end-to-end smoke suite
│   ├── editor/                      # CodeMirror language resolvers & HMR dual-mirror tests
│   ├── error-recovery/              # AST & error fixer tests
│   ├── file-tree/                   # Virtual file tree hierarchy & icon tests
│   └── security/                    # Proxy routing & SSRF security tests
├── types/                           # TypeScript Interfaces & Contract Definitions
│   └── workspace.ts                 # Workspace, FileData, AttachedFile & LiveError types
├── .node-version                    # Node engine specification (22.24.0)
└── package.json                     # Node dependencies & build scripts
```

---

## ⚙️ Environment Configuration

Copy `.env.example` to `.env` and fill in the values. The **Required** part is needed to run the app. Email messages and Stripe payments turn on once their keys are filled in.

---

## 🚀 Getting Started

### 1. System Requirements
- **Node.js:** `v22.19.0` or higher (v22.24.0 recommended)
- **NPM / PNPM / Yarn:** Package manager of your choice
- **PostgreSQL Database:** Supabase or local PostgreSQL instance

### 2. Installation
```bash
# Clone the repository
git clone https://github.com/your-username/ai_website_builder_nextjs_16.git

# Navigate into the project folder
cd ai_website_builder_nextjs_16

# Install dependencies
npm install
```

### 3. Database Migration
Generate the Prisma Client and sync your relational database schema:
```bash
# Generate Prisma Client (runs automatically on postinstall)
npm run postinstall

# Push database schema to PostgreSQL
npx prisma db push
```

### 4. Run Development Server
```bash
npm run dev
```
Open [http://localhost:3000](http://localhost:3000) in your browser to start building.

---

## 📜 NPM Scripts Overview

| Command | Action |
| :--- | :--- |
| `npm run dev` | Boots up Next.js 16 development server on `localhost:3000` |
| `npm run build` | Builds Next.js production bundle via `scripts/build.mjs` |
| `npm start` | Starts Next.js production server (`next start -H 0.0.0.0`) |
| `npm test` | Runs Vitest unit & integration test suite |
| `npm run test:integration` | Credit, payment and sign-in tests on a local Postgres (`TEST_DATABASE_URL`) |
| `npm run test:e2e` | Browser tests on a production build and a local Postgres (`E2E_DATABASE_URL`). |
| `npm run postinstall` | Automatically triggers `prisma generate` after package installs |
| `npm run lint` | Runs ESLint validation across all TypeScript and React files |

---

## 📡 API Endpoint Reference

### 1. `POST /api/gen-ai-code`
- **Description:** Generates or iterates on workspace components and files from user prompts, optional multi-format attachments, and optional Web Search / URL Context grounding.
- **Workflow:**
  1. Checks the signed-in user and validates request body + `16 MB` ceiling via Zod (`GenAiCodeRequestSchema`).
  2. Runs Arcjet threat/bot/shield checks and atomically locks user credits (`reserveCredits`).
  3. Loads binary `inlineData` attachments strictly for the latest user turn (`12 MB` RAM budget) so multi-turn chats stay Render-Free safe.
  4. Streams thoughts & JSON via `streamGeminiWithFallback` (optionally enabling `googleSearch` and SSRF-safe `urlContext` with automatic tool-compatibility downgrade).
  5. Parses/repairs JSON, validates NPM dependencies, runs AST syntax self-healing, replaces broken Unsplash 404 image links (`healBrokenUnsplashUrls`), and commits atomically with compressed workspace snapshots (`commitWorkspaceTurn`).

### 2. `POST /api/improve`
- **Description:** Refines, fixes bugs, or updates existing workspace code files via iterative AI prompts or 1-click live error bridge (Pro plan).
- **Workflow:**
  1. Validates Zod payload (`ImproveRequestSchema`), Arcjet protection, Pro plan authorization, workspace ownership, and atomic credit lock.
  2. Switches cleanly into selective context mode on larger repos (`>12` files or `>35k` chars) with optional web/URL grounding notes.
  3. Runs `runGeminiImproveAgent` natively over `@google/genai` `ai.chats.create` + `chat.sendMessageStream` (`read_file`, `search_files`, `patch_file`, `update_file`, `done_improving`).
  4. Validates NPM dependencies, heals syntax/media URLs, checks abort status, and commits versioned files & snapshots atomically.

### 3. `POST / GET / DELETE /api/research`
- **Description:** Pro-gated Deep Research assistant over `v1beta` `@google/genai` background Interactions (`deep-research-preview-04-2026` and `deep-research-max-preview-04-2026`) enabling `thinking_summaries: "auto"`, native `visualization: "auto"`, optional `collaborative_planning`, multimodal PDF/image context, follow-up `previous_interaction_id`, citation extraction, `?stream=1` resumable SSE (`last_event_id`), and automatic grounded `googleSearch` synthesis fallback.

### 4. `POST /api/sandbox` & `/api/sandbox/proxy`
- **Description:** Manages E2B Cloud MicroVM lifecycles (`warm`, `start`, `sync`, `screenshot`, `health`/`ping`, `pause`, `stop`) with ownership verification, `warmSandboxId` reuse, headless Playwright screenshot/telemetry capture inside E2B, and SSRF-hardened authenticated reverse proxying.

### 5. `POST /api/visual-audit`
- **Description:** Captures `1440×900` & `375×812` preview screenshots inside the user's owned E2B microVM and runs multimodal Gemini Vision + Chromium overflow/broken-image inspection (`runGeminiVisualAudit`) to generate surgical polish fixes when triggered via **Polish UI**.

### 6. `GET /api/health`
- **Description:** Lightweight health monitoring endpoint returning DB-verified system status for uptime monitors and Render health checks.

---

## ☁️ Deployment Guide

### Deploying to Render
1. Connect your repository to **Render**.
2. Render automatically detects `render.yaml` blueprint.
3. Node engine is pinned via `.node-version` (`22.24.0`).
4. Health checks run against `/api/health`.
5. Set required secret environment variables (`GEMINI_API_KEY`, `DATABASE_URL`, `DIRECT_URL`, `ARCJET_KEY`, sign-in and Stripe keys) in the Render Dashboard. Choose **Save, rebuild, and deploy**: the sign-in choice is made during the build.

### Deploying to Vercel
1. Import repository into **Vercel**.
2. Configure Environment Variables in the project settings.
3. Ensure `DATABASE_URL` uses the pooled connection string (`pgbouncer=true`).
4. Set Build Command to `npm run build`.
5. Deploy!

---

## Backups and alerts

Three free GitHub Actions jobs look after the live site. GitHub emails the owner when one fails.

- **Tests** (`tests.yml`): types, style, unit, database and browser tests on every push.
- **Site is up** (`uptime.yml`): asks the live site and its database for a sign of life about twice an hour.
- **Daily backup** (`backup.yml`): copies the database, restores the copy to prove it works, encrypts it and keeps it for 90 days. It needs the `BACKUP_DATABASE_URL` repository secret, with the same value as `DIRECT_URL`. Uploaded images are not part of it.

GitHub pauses scheduled jobs after 60 days without a commit. Turn them back on in the Actions tab.

To open a backup, download `zephyre-backup` from a run of the job, unzip it, and use the private key, which is never stored in this repository:

```bash
node scripts/backup-crypto.mjs open zephyre-2026-12-25.zbk backup.dump path/to/backup-private-key.pem
pg_restore --no-owner --no-privileges -d "postgresql://..." backup.dump
```

Restore into a new, empty database first and check it before replacing anything.

---

## 🤝 Contributing

Contributions, issues, and feature requests are welcome! Feel free to check out the repository issues page.

1. Fork the Project
2. Create your Feature Branch (`git checkout -b feature/AmazingFeature`)
3. Commit your Changes (`git commit -m 'Add some AmazingFeature'`)
4. Push to the Branch (`git checkout -b feature/AmazingFeature`)
5. Open a Pull Request

---

## 📄 License

This project is open-source and available under the [MIT License](LICENSE).
