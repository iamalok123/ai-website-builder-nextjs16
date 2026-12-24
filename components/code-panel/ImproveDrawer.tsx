"use client";

import { ArrowUp, Bot, Loader2 } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";

interface ImproveDrawerProps {
    showImproveInput: boolean;
    onOpen: () => void;
    onClose: () => void;
    improveInput: string;
    onChangeInput: (val: string) => void;
    onSubmit: () => void;
    isImproving: boolean;
}

export function ImproveDrawer({
    showImproveInput,
    onOpen,
    onClose,
    improveInput,
    onChangeInput,
    onSubmit,
    isImproving,
}: ImproveDrawerProps) {
    return (
        <div className="border-t border-border bg-surface-panel px-3.5 py-2">
            {showImproveInput ? (
                <div className="flex items-center gap-2">
                    <Input
                        type="text"
                        value={improveInput}
                        onChange={(e) => onChangeInput(e.target.value)}
                        onKeyDown={(e) => e.key === "Enter" && onSubmit()}
                        placeholder="Describe what you want AI to improve (e.g. 'Add dark mode toggle')..."
                        className="h-8 flex-1 rounded-md border-border/80 bg-background/70 px-3 text-xs text-foreground placeholder:text-muted-foreground"
                    />
                    <Button
                        size="sm"
                        onClick={onSubmit}
                        disabled={isImproving || !improveInput.trim()}
                        className="h-8 rounded-md px-2.5 text-xs font-medium cursor-pointer"
                    >
                        {isImproving ? (
                            <Loader2 className="h-3.5 w-3.5 animate-spin" />
                        ) : (
                            <ArrowUp className="h-3.5 w-3.5" />
                        )}
                    </Button>
                    <Button
                        size="sm"
                        variant="ghost"
                        onClick={onClose}
                        className="h-8 text-xs text-muted-foreground hover:text-foreground cursor-pointer"
                    >
                        Cancel
                    </Button>
                </div>
            ) : (
                <button
                    type="button"
                    onClick={onOpen}
                    className="flex items-center gap-2 text-xs font-medium text-muted-foreground hover:text-foreground transition-colors cursor-pointer"
                >
                    <Bot className="h-3.5 w-3.5" />
                    <span>Ask AI to improve this project...</span>
                </button>
            )}
        </div>
    );
}
