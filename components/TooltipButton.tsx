"use client";

import type { ComponentProps, ReactNode } from "react";
import { Button } from "@/components/ui/button";
import { Kbd } from "@/components/ui/kbd";
import { Tooltip, TooltipContent, TooltipTrigger } from "@/components/ui/tooltip";

interface TooltipButtonProps extends ComponentProps<typeof Button> {
    /** Names the action for the tooltip and for screen readers. */
    label: string;
    hint?: ReactNode;
    shortcut?: string;
    side?: "top" | "bottom" | "left" | "right";
}

/** A button whose tooltip and accessible name always agree. */
export function TooltipButton({ label, hint, shortcut, side = "bottom", variant = "ghost", ...props }: TooltipButtonProps) {
    return (
        <Tooltip>
            <TooltipTrigger render={<Button variant={variant} aria-label={label} {...props} />} />
            <TooltipContent side={side}>
                {hint ?? label}
                {shortcut ? <Kbd>{shortcut}</Kbd> : null}
            </TooltipContent>
        </Tooltip>
    );
}
