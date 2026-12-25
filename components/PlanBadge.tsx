import { Badge } from "@/components/ui/badge";
import { PLANS, type Plan } from "@/lib/plans/catalog";
import { cn } from "@/lib/utils";

/** Names a plan: the one someone is on, or the one a locked control needs. */
export function PlanBadge({ plan, className }: { plan: Plan; className?: string }) {
    return (
        <Badge
            variant="secondary"
            className={cn(
                plan === "pro" && "bg-z-ink text-z-canvas",
                plan === "standard" && "bg-z-accent/15 text-z-accent-text",
                className
            )}
        >
            {PLANS[plan].label}
        </Badge>
    );
}
