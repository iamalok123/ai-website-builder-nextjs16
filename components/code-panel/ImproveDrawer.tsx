"use client";

import { ArrowUpIcon, WandSparklesIcon, XIcon } from "lucide-react";
import { Button } from "@/components/ui/button";
import { InputGroup, InputGroupAddon, InputGroupButton, InputGroupInput } from "@/components/ui/input-group";
import { Spinner } from "@/components/ui/spinner";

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
        <div className="flex h-11 shrink-0 items-center border-t bg-card px-2">
            {showImproveInput ? (
                <InputGroup className="h-8">
                    <InputGroupInput
                        autoFocus
                        value={improveInput}
                        onChange={(event) => onChangeInput(event.target.value)}
                        onKeyDown={(event) => {
                            if (event.key === "Enter" && !event.nativeEvent.isComposing) onSubmit();
                            if (event.key === "Escape") onClose();
                        }}
                        aria-label="What should be improved"
                        placeholder="What should be improved?"
                    />
                    <InputGroupAddon align="inline-end" className="gap-0.5">
                        <InputGroupButton size="icon-xs" aria-label="Cancel" onClick={onClose}>
                            <XIcon />
                        </InputGroupButton>
                        <InputGroupButton
                            size="icon-xs"
                            variant="default"
                            aria-label="Improve"
                            onClick={onSubmit}
                            disabled={isImproving || !improveInput.trim()}
                        >
                            {isImproving ? <Spinner /> : <ArrowUpIcon />}
                        </InputGroupButton>
                    </InputGroupAddon>
                </InputGroup>
            ) : (
                <Button variant="ghost" size="sm" onClick={onOpen} className="font-normal text-muted-foreground">
                    <WandSparklesIcon data-icon="inline-start" />
                    Improve the whole project
                </Button>
            )}
        </div>
    );
}
