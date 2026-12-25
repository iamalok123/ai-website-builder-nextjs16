import { ACTION_COST, FIXES_IN_A_ROW, FREE_STOPS_PER_DAY, PLANS, type Plan } from "@/lib/plans/catalog";
import { DAILY_LIMITS, FEATURES, hasFeature, PLAN_LIMITS, type Feature } from "@/lib/plans/entitlements";

/** Text for the pricing cards, built from the rules the server enforces. */

const number = new Intl.NumberFormat("en-US");
export const formatCredits = (credits: number) => number.format(credits);

export const PLAN_COPY: Record<Plan, { tagline: string; includes: string; action: string }> = {
    free: { tagline: "Try ideas and see them running.", includes: "What you get", action: "Start free" },
    standard: { tagline: "For building every week.", includes: "Everything in Free, plus", action: "Get Standard" },
    pro: { tagline: "For shipping client and product work.", includes: "Everything in Standard, plus", action: "Get Pro" },
};

const builds = (count: number) => (count === 1 ? "1 build at a time" : `${count} builds at the same time`);

export const PLAN_HIGHLIGHTS: Record<Plan, string[]> = {
    free: [
        "Full React and Python apps",
        "Live preview and code editor",
        "Export to ZIP",
        `${PLAN_LIMITS.free.versions} saved versions per project`,
        builds(PLAN_LIMITS.free.concurrentBuilds),
    ],
    standard: [
        "Upload images, mockups and PDFs",
        "Project instructions for every build",
        "Duplicate any project",
        `${PLAN_LIMITS.standard.versions} saved versions per project`,
        builds(PLAN_LIMITS.standard.concurrentBuilds),
        "Ahead of Free when builds queue",
    ],
    pro: [
        "Zephyre Pro agent for bigger improvements",
        `Deep research with sources, ${DAILY_LIMITS.research} a day`,
        `${PLAN_LIMITS.pro.versions} saved versions per project`,
        builds(PLAN_LIMITS.pro.concurrentBuilds),
        "First in line when builds queue",
    ],
};

/** "About 50 new sites or 125 changes" */
export function creditsInWork(credits: number): string {
    return `About ${formatCredits(Math.floor(credits / ACTION_COST.new_site))} new sites or ${formatCredits(
        Math.floor(credits / ACTION_COST.change)
    )} changes`;
}

export const PRICE_SUMMARY = `A new site is ${ACTION_COST.new_site} credits, a change is ${ACTION_COST.change} and an error fix is ${ACTION_COST.fix} (up to ${FIXES_IN_A_ROW} in a row). Runs that fail are free, and so are ${FREE_STOPS_PER_DAY} stopped runs a day.`;

type Cell = boolean | string;
const perPlan = (value: (plan: Plan) => Cell): Record<Plan, Cell> => ({
    free: value("free"),
    standard: value("standard"),
    pro: value("pro"),
});
const feature = (key: Feature) => ({ label: FEATURES[key].label, values: perPlan((plan) => hasFeature(plan, key)) });

export const COMPARISON: Array<{ label: string; values: Record<Plan, Cell> }> = [
    { label: "Credits each month", values: perPlan((plan) => formatCredits(PLANS[plan].credits)) },
    { label: "Live preview and ZIP export", values: perPlan(() => true) },
    { label: "Web search while building", values: perPlan(() => true) },
    { label: "Buy extra credits", values: perPlan(() => true) },
    feature("image_uploads"),
    feature("project_instructions"),
    feature("duplicate_project"),
    { label: "Saved versions per project", values: perPlan((plan) => String(PLAN_LIMITS[plan].versions)) },
    { label: "Builds at the same time", values: perPlan((plan) => String(PLAN_LIMITS[plan].concurrentBuilds)) },
    { label: "Place in the build queue", values: { free: "Normal", standard: "Ahead of Free", pro: "First" } },
    feature("pro_agent"),
    feature("deep_research"),
];
