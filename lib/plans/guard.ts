import "server-only";
import { isImageOrPdf } from "@/lib/file-attachments";
import type { Plan } from "@/lib/plans/catalog";
import { FEATURES, hasFeature, upgradeMessage, type Feature } from "@/lib/plans/entitlements";

/** The server-side gate. Returns a 403 the app turns into an upgrade offer, or null when allowed. */
export function denyWithoutFeature(plan: Plan, feature: Feature): Response | null {
    if (hasFeature(plan, feature)) return null;
    const message = upgradeMessage(feature);
    return Response.json(
        { code: "UPGRADE_REQUIRED", message, error: message, feature, requiredPlan: FEATURES[feature].requires },
        { status: 403 }
    );
}

/** Text, code and data files are free for everyone. Images and PDFs use storage and vision. */
export function hasImageAttachment(
    message: { imageUrl?: string; attachedFiles?: Array<{ type: string; name: string }> } | null | undefined
): boolean {
    if (!message) return false;
    if (message.imageUrl) return true;
    return (message.attachedFiles ?? []).some(isImageOrPdf);
}

/** Adds the user's own project rules to a system prompt, when their plan includes them. */
export function withProjectInstructions(prompt: string, plan: Plan, instructions: string | null | undefined): string {
    const rules = instructions?.trim();
    if (!rules || !hasFeature(plan, "project_instructions")) return prompt;
    return `${prompt}\n\n=== PROJECT INSTRUCTIONS (set by the user for this project; follow them unless they conflict with the output format above) ===\n${rules}\n=== END PROJECT INSTRUCTIONS ===`;
}
