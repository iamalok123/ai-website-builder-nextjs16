"use client";

import { ChevronDownIcon, CircleAlertIcon, WrenchIcon, XIcon } from "lucide-react";
import { TooltipButton } from "@/components/TooltipButton";
import { Alert, AlertDescription, AlertTitle } from "@/components/ui/alert";
import { Button } from "@/components/ui/button";
import { CodeBlock, CodeBlockContent } from "@/components/ui/code-block";
import { Collapsible, CollapsibleContent, CollapsibleTrigger } from "@/components/ui/collapsible";
import { Spinner } from "@/components/ui/spinner";
import type { ErrorInfo } from "@/lib/error-fixer";

export interface ErrorRecoveryBannerProps {
    activeError: ErrorInfo;
    fallbackTitle: string;
    showErrorDetails: boolean;
    onToggleDetails: () => void;
    isBusy: boolean;
    onFix: () => void;
    onDismiss: () => void;
}

export function ErrorRecoveryBanner({
    activeError,
    fallbackTitle,
    showErrorDetails,
    onToggleDetails,
    isBusy,
    onFix,
    onDismiss,
}: ErrorRecoveryBannerProps) {
    const details = activeError.codeFrame || activeError.stack;
    const where = activeError.file
        ? `${activeError.file}${activeError.line ? `:${activeError.line}` : ""}`
        : fallbackTitle;

    return (
        <Alert
            variant="destructive"
            className="absolute inset-x-3 bottom-3 z-30 mx-auto w-auto max-w-3xl animate-in bg-card shadow-lg duration-200 fade-in slide-in-from-bottom-2"
        >
            <CircleAlertIcon />
            <AlertTitle className="pr-8 wrap-anywhere">{where}</AlertTitle>
            <AlertDescription className="flex min-w-0 flex-col gap-3">
                <p className="line-clamp-3 wrap-anywhere text-foreground">{activeError.message}</p>
                <Collapsible open={showErrorDetails} onOpenChange={onToggleDetails}>
                    <div className="flex flex-wrap items-center gap-2">
                        <Button size="sm" disabled={isBusy} onClick={onFix}>
                            {isBusy ? <Spinner data-icon="inline-start" /> : <WrenchIcon data-icon="inline-start" />}
                            {isBusy ? "Fixing" : "Fix it"}
                        </Button>
                        {details ? (
                            <CollapsibleTrigger render={<Button size="sm" variant="ghost" className="group text-foreground" />}>
                                {showErrorDetails ? "Hide details" : "Show details"}
                                <ChevronDownIcon
                                    data-icon="inline-end"
                                    className="transition-transform group-aria-expanded:rotate-180"
                                />
                            </CollapsibleTrigger>
                        ) : null}
                    </div>
                    {details ? (
                        <CollapsibleContent className="pt-3">
                            <CodeBlock size="sm" variant="destructive">
                                <CodeBlockContent wrap className="max-h-40">
                                    {details}
                                </CodeBlockContent>
                            </CodeBlock>
                        </CollapsibleContent>
                    ) : null}
                </Collapsible>
            </AlertDescription>
            <TooltipButton
                label="Dismiss error"
                side="left"
                size="icon-xs"
                onClick={onDismiss}
                className="absolute top-2 right-2 text-foreground"
            >
                <XIcon />
            </TooltipButton>
        </Alert>
    );
}
