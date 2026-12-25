import { PLANS, type Plan } from "@/lib/plans/catalog";

/**
 * What each plan includes. The server guards, the workspace controls and the
 * pricing cards all read this file, so a card can never promise something the
 * server does not enforce.
 */

const PLAN_RANK: Record<Plan, number> = { free: 0, standard: 1, pro: 2 };

export type Feature =
    | "image_uploads"
    | "project_instructions"
    | "duplicate_project"
    | "pro_agent"
    | "deep_research";

export const FEATURES: Record<Feature, { label: string; requires: Plan }> = {
    image_uploads: { label: "Image and PDF uploads", requires: "standard" },
    project_instructions: { label: "Project instructions", requires: "standard" },
    duplicate_project: { label: "Duplicate projects", requires: "standard" },
    pro_agent: { label: "Zephyre Pro agent", requires: "pro" },
    deep_research: { label: "Deep research", requires: "pro" },
};

export interface PlanLimits {
    /** Saved versions kept per project. */
    versions: number;
    /** AI runs one person can have going at once. */
    concurrentBuilds: number;
    /** Higher goes first when every build slot is taken. */
    queuePriority: number;
}

export const PLAN_LIMITS: Record<Plan, PlanLimits> = {
    free: { versions: 5, concurrentBuilds: 1, queuePriority: 0 },
    standard: { versions: 20, concurrentBuilds: 2, queuePriority: 1 },
    pro: { versions: 50, concurrentBuilds: 3, queuePriority: 2 },
};

export const MAX_VERSIONS_ANY_PLAN = Math.max(...Object.values(PLAN_LIMITS).map((l) => l.versions));

export const MAX_INSTRUCTIONS_LENGTH = 2_000;

/** Runs per UTC day for tools that do not cost credits. */
export const DAILY_LIMITS = { research: 10, audit: 10 } as const;

export function comparePlans(a: Plan, b: Plan): number {
    return PLAN_RANK[a] - PLAN_RANK[b];
}

export function hasFeature(plan: Plan, feature: Feature): boolean {
    return comparePlans(plan, FEATURES[feature].requires) >= 0;
}

export function upgradeMessage(feature: Feature): string {
    const { label, requires } = FEATURES[feature];
    const verb = label.endsWith("s") ? "are" : "is";
    return `${label} ${verb} part of the ${PLANS[requires].label} plan${requires === "standard" ? " and above" : ""}.`;
}
