"use client";

import { useState } from "react";
import {
    AlertDialog,
    AlertDialogAction,
    AlertDialogCancel,
    AlertDialogContent,
    AlertDialogDescription,
    AlertDialogFooter,
    AlertDialogHeader,
    AlertDialogTitle,
} from "@/components/ui/alert-dialog";
import { Spinner } from "@/components/ui/spinner";
import { versionsAfter } from "@/lib/versions";

export interface GoBackPlan {
    number: number;
    /** The newest version when it was asked. The same number means undoing edits made by hand. */
    latest: number;
}

interface GoBackDialogProps {
    /** Null closes the dialog. */
    plan: GoBackPlan | null;
    isWorking: boolean;
    onConfirm: () => void;
    onClose: () => void;
}

/** Says exactly what will be deleted before anything is. */
export function GoBackDialog({ plan, isWorking, onConfirm, onClose }: GoBackDialogProps) {
    // The text stays while the dialog fades out.
    const [shown, setShown] = useState<GoBackPlan>({ number: 1, latest: 1 });
    if (plan && plan !== shown) setShown(plan);
    const { number, latest } = shown;
    const isUndo = number === latest;
    return (
        <AlertDialog open={plan !== null} onOpenChange={(open) => !open && !isWorking && onClose()}>
            <AlertDialogContent>
                <AlertDialogHeader>
                    <AlertDialogTitle>{isUndo ? "Undo your hand edits?" : `Go back to V${number}?`}</AlertDialogTitle>
                    <AlertDialogDescription>
                        {isUndo
                            ? `The code goes back to how V${number} was built. What you typed since then is deleted. This cannot be undone.`
                            : `${versionsAfter(number, latest)} will be deleted, with ${latest === number + 1 ? "its" : "their"} code and all chat below V${number}. Your next change becomes V${number + 1}. This cannot be undone, and credits already used are not returned.`}
                    </AlertDialogDescription>
                </AlertDialogHeader>
                <AlertDialogFooter>
                    <AlertDialogCancel disabled={isWorking}>Cancel</AlertDialogCancel>
                    <AlertDialogAction variant="destructive" onClick={onConfirm} disabled={isWorking}>
                        {isWorking ? <Spinner data-icon="inline-start" /> : null}
                        {isUndo ? "Undo edits" : `Go to V${number}`}
                    </AlertDialogAction>
                </AlertDialogFooter>
            </AlertDialogContent>
        </AlertDialog>
    );
}
