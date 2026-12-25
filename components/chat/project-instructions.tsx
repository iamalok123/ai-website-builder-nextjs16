"use client";

import { useState } from "react";
import { toast } from "sonner";
import { explainFailure } from "@/lib/auth/session-ended";
import { saveProjectInstructions } from "@/actions/workspace";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Spinner } from "@/components/ui/spinner";
import { Textarea } from "@/components/ui/textarea";
import { MAX_INSTRUCTIONS_LENGTH } from "@/lib/plans/entitlements";

interface ProjectInstructionsProps {
    open: boolean;
    onOpenChange: (open: boolean) => void;
    workspaceId: string;
    value: string;
    onSaved: (value: string) => void;
}

/** Rules that are added to every build of this project. */
export function ProjectInstructions({ open, onOpenChange, workspaceId, value, onSaved }: ProjectInstructionsProps) {
    const [draft, setDraft] = useState(value);
    const [saving, setSaving] = useState(false);

    const save = async () => {
        setSaving(true);
        const text = draft.trim();
        const result = await saveProjectInstructions(workspaceId, text).catch(() => null);
        setSaving(false);
        if (!result?.success) {
            explainFailure(result, "Couldn't save the instructions. Please try again.");
            return;
        }
        onSaved(text);
        onOpenChange(false);
        toast.success(text ? "Instructions saved. The next build follows them." : "Instructions removed.");
    };

    return (
        <Dialog open={open} onOpenChange={onOpenChange}>
            <DialogContent className="sm:max-w-lg">
                <DialogHeader>
                    <DialogTitle>Project instructions</DialogTitle>
                    <DialogDescription>
                        Zephyre follows these in every build of this project, so you don&apos;t have to repeat them.
                    </DialogDescription>
                </DialogHeader>
                <div className="flex flex-col gap-1.5">
                    <Textarea
                        aria-label="Project instructions"
                        value={draft}
                        onChange={(event) => setDraft(event.target.value)}
                        maxLength={MAX_INSTRUCTIONS_LENGTH}
                        placeholder={"Use British spelling.\nKeep the brand colour #0F766E.\nPrices are in euros."}
                        className="max-h-72 min-h-40 text-base md:text-sm"
                    />
                    <p className="text-right text-xs text-muted-foreground tabular-nums">
                        {draft.length} / {MAX_INSTRUCTIONS_LENGTH}
                    </p>
                </div>
                <DialogFooter>
                    <Button variant="outline" onClick={() => onOpenChange(false)} disabled={saving}>
                        Cancel
                    </Button>
                    <Button onClick={save} disabled={saving || draft.trim() === value.trim()}>
                        {saving ? <Spinner data-icon="inline-start" /> : null}
                        Save
                    </Button>
                </DialogFooter>
            </DialogContent>
        </Dialog>
    );
}
