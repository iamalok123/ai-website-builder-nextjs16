"use client";

import { ArrowUp, Bot, Loader2 } from "lucide-react";
import { Button } from "@/components/ui/button";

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
        <div className="border-t border-white/5 bg-[#12121a] px-4 py-2.5">
            {showImproveInput ? (
                <div className="flex items-center gap-2">
                    <input
                        type="text"
                        value={improveInput}
                        onChange={(e) => onChangeInput(e.target.value)}
                        onKeyDown={(e) => e.key === "Enter" && onSubmit()}
                        placeholder="Describe what you want AI to improve (e.g. 'Add dark mode toggle')..."
                        className="flex-1 rounded-xl border border-white/10 bg-black/60 px-3.5 py-2 text-xs text-white placeholder-zinc-500 outline-none focus:border-orange-500/50"
                    />
                    <Button
                        size="sm"
                        onClick={onSubmit}
                        disabled={isImproving || !improveInput.trim()}
                        className="h-8 rounded-xl bg-orange-600 hover:bg-orange-500 text-white font-semibold text-xs px-3"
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
                        className="h-8 text-xs text-zinc-500 hover:text-white"
                    >
                        Cancel
                    </Button>
                </div>
            ) : (
                <button
                    onClick={onOpen}
                    className="flex items-center gap-2 text-xs font-medium text-orange-400 hover:text-orange-300 transition-colors cursor-pointer"
                >
                    <Bot className="h-3.5 w-3.5" />
                    Ask AI to improve this project...
                </button>
            )}
        </div>
    );
}
