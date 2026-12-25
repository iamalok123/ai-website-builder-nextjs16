import { PLANS } from "@/lib/plans/catalog";
import { formatCredits, PRICE_SUMMARY } from "@/lib/plans/pricing-content";

export const NAV_LINKS = [
    { id: "demo", label: "Demo" },
    { id: "features", label: "Features" },
    { id: "how-it-works", label: "How it works" },
    { id: "examples", label: "Examples" },
    { id: "pricing", label: "Pricing" },
    { id: "faq", label: "FAQ" },
] as const;

/** Short label for the button, full prompt for the box. */
export const STARTERS = [
    { label: "Finance tracker", prompt: "A personal finance tracker with monthly budget breakdowns" },
    { label: "Online store", prompt: "An e-commerce storefront with cart & instant checkout" },
    { label: "Habit tracker", prompt: "A habit streak tracker with GitHub-style heatmaps" },
    { label: "Analytics dashboard", prompt: "A modern SaaS analytics dashboard with interactive metrics & charts" },
    { label: "Arcade game", prompt: "A retro pixel arcade game with high scores & leaderboards" },
    { label: "Notes app", prompt: "A markdown note-taking app with split-screen live preview" },
] as const;

export const PLACEHOLDERS = [
    "A task manager with priority labels and drag-and-drop…",
    "A booking page for a two-chair barber shop…",
    "A markdown notes app with live preview…",
    "An expense tracker with monthly breakdowns…",
    "A habit tracker with streaks and heatmaps…",
];

/**
 * Apps Zephyre generated from exactly these prompts (see evals/). Images are screenshots of the
 * running result, and file names and line counts are the real ones.
 */
export const BUILDS = [
    {
        id: "florist-landing",
        name: "Flores de Lisboa",
        kind: "Florist",
        prompt: "A landing page for a boutique florist in Lisbon with a seasonal bouquet showcase and an order enquiry form",
        fileCount: 26,
        files: [
            { path: "src/App.jsx", lines: 588 },
            { path: "src/components/OrderModal.jsx", lines: 168 },
            { path: "src/components/CustomArrangementDialog.jsx", lines: 156 },
            { path: "src/components/BouquetCard.jsx", lines: 102 },
            { path: "src/data/seed.json", lines: 97 },
        ],
    },
    {
        id: "kanban",
        name: "Taskflow Board",
        kind: "Kanban board",
        prompt: "A kanban task board with columns, priorities, due dates and the ability to add and move tasks",
        fileCount: 21,
        files: [
            { path: "src/App.jsx", lines: 317 },
            { path: "src/components/TaskModal.jsx", lines: 184 },
            { path: "src/components/TaskCard.jsx", lines: 114 },
            { path: "src/data/seed.json", lines: 71 },
            { path: "src/index.css", lines: 69 },
        ],
    },
    {
        id: "recipe-site",
        name: "Savoria",
        kind: "Recipe site",
        prompt: "Recipe collection site with search, filters by cuisine and a recipe detail view",
        fileCount: 23,
        files: [
            { path: "src/App.jsx", lines: 279 },
            { path: "src/components/CreateRecipeModal.jsx", lines: 242 },
            { path: "src/data/seed.json", lines: 215 },
            { path: "src/components/RecipeDetailModal.jsx", lines: 188 },
            { path: "src/components/RecipeCard.jsx", lines: 99 },
        ],
    },
    {
        id: "saas-pricing",
        name: "Vantage",
        kind: "SaaS site",
        prompt: "Marketing site for a B2B analytics SaaS with hero, features, pricing tiers and FAQ",
        fileCount: 23,
        files: [
            { path: "src/App.jsx", lines: 398 },
            { path: "src/components/motion/floating-navbar.jsx", lines: 99 },
            { path: "src/components/motion/animated-number-ticker.jsx", lines: 71 },
            { path: "src/components/motion/bento-grid.jsx", lines: 62 },
            { path: "src/index.css", lines: 59 },
        ],
    },
] as const;

export type Build = (typeof BUILDS)[number];

export const STEPS = [
    {
        label: "Describe your app",
        desc: "Type a prompt or start from an example. Attach a screenshot or mockup if you have one, and turn on Search when the content needs current facts.",
    },
    {
        label: "Zephyre writes the code",
        desc: "Gemini plans the project, then writes React and Tailwind components, sample data and styles. You see each file as it arrives.",
    },
    {
        label: "Preview and refine",
        desc: "The app starts in its own cloud sandbox. Ask for changes in chat or edit the source, and go back to an earlier version whenever you like.",
    },
    {
        label: "Export it",
        desc: "Download the whole project as a ZIP and host it wherever you want.",
    },
];

export const FAQS = [
    {
        question: "Do I need design or coding skills?",
        answer: "No. Describe what you want in plain language and keep asking for changes until it looks right. If you do write code, every file is open for you to edit.",
    },
    {
        question: "What does Zephyre actually build?",
        answer: "Complete React and Tailwind projects, or Python apps, with components, styles and sample data. They run in a cloud sandbox so you can click through them straight away.",
    },
    {
        question: "What are credits?",
        answer: `Credits pay for finished work. ${PRICE_SUMMARY} Free includes ${PLANS.free.credits} credits a month, Standard ${PLANS.standard.credits} and Pro ${formatCredits(PLANS.pro.credits)}. You can add more at any time, and bought credits never expire.`,
    },
    {
        question: "Are my projects saved?",
        answer: "Yes. Each project is saved to your account with its chat and version history, so you can come back, restore an earlier version or keep building.",
    },
    {
        question: "Can I take my project elsewhere?",
        answer: "Yes. Download the full project as a ZIP, or copy individual files from the editor. It is ordinary code with no Zephyre runtime to keep paying for.",
    },
    {
        question: "Who can see what I make?",
        answer: "Projects belong to your account and only open when you are signed in to it. A running preview has its own web address, and anyone you give that address to can open it while the preview is live.",
    },
];
