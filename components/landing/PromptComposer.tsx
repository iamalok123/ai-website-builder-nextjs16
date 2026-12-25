"use client";

import { useEffect, useRef, useState } from "react";
import { ArrowUp, FileCode, Globe, X } from "lucide-react";
import { toast } from "sonner";
import { useSession } from "@/components/auth/session-context";
import { AttachmentPlusMenu } from "@/components/AttachmentPlusMenu";
import {
    Attachment,
    AttachmentAction,
    AttachmentActions,
    AttachmentContent,
    AttachmentDescription,
    AttachmentGroup,
    AttachmentMedia,
    AttachmentTitle,
} from "@/components/ui/attachment";
import { Button } from "@/components/ui/button";
import { Spinner } from "@/components/ui/spinner";
import { Toggle } from "@/components/ui/toggle";
import { useAccount } from "@/lib/account-store";
import { PLACEHOLDERS } from "@/lib/data";
import {
    formatFileSize,
    isImageOrPdf,
    MAX_ATTACHMENTS_PER_REQUEST,
    processFileAttachment,
    validateAttachment,
} from "@/lib/file-attachments";
import { updateLandingPrompt, useLandingPrompt } from "@/lib/landing-prompt";
import { hasFeature } from "@/lib/plans/entitlements";
import { openPricing } from "@/lib/pricing-dialog";
import { cn } from "@/lib/utils";
import { useStartProject } from "./useStartProject";

interface PromptComposerProps {
    /** The hero box also takes attachments and has the web search switch. */
    full?: boolean;
    className?: string;
}

export function PromptComposer({ full = false, className }: PromptComposerProps) {
    const isSignedIn = useSession().status === "signed-in";
    const { plan = "free" } = useAccount(isSignedIn);
    const canUploadImages = hasFeature(plan, "image_uploads");
    const { prompt, webSearch, files } = useLandingPrompt();
    const { start, waiting } = useStartProject();
    const textareaRef = useRef<HTMLTextAreaElement>(null);
    const [isAttaching, setIsAttaching] = useState(false);
    const [isFocused, setIsFocused] = useState(false);
    const [placeholderIndex, setPlaceholderIndex] = useState(0);

    useEffect(() => {
        if (isFocused || prompt) return;
        const timer = setInterval(
            () => setPlaceholderIndex((index) => (index + 1) % PLACEHOLDERS.length),
            3200
        );
        return () => clearInterval(timer);
    }, [isFocused, prompt]);

    useEffect(() => {
        const el = textareaRef.current;
        if (!el) return;
        el.style.height = "auto";
        el.style.height = `${Math.min(el.scrollHeight, 200)}px`;
    }, [prompt]);

    const submit = () => {
        if (!start()) textareaRef.current?.focus();
    };

    const handleFilesSelected = async (selected: File[]) => {
        if (!selected.length) return;
        if (!canUploadImages && selected.some(isImageOrPdf)) {
            openPricing("image_uploads");
            return;
        }
        if (files.length + selected.length > MAX_ATTACHMENTS_PER_REQUEST) {
            toast.error(`You can attach up to ${MAX_ATTACHMENTS_PER_REQUEST} files.`);
            return;
        }

        setIsAttaching(true);
        for (const file of selected) {
            const check = validateAttachment(file);
            if (!check.valid) {
                toast.error(check.error);
                continue;
            }
            try {
                const processed = await processFileAttachment(file, { upload: isSignedIn });
                updateLandingPrompt((prev) => ({ files: [...prev.files, processed] }));
            } catch (err) {
                toast.error(err instanceof Error ? err.message : "Failed to process file");
            }
        }
        setIsAttaching(false);
    };

    return (
        <div
            className={cn(
                "rounded-2xl border border-z-line bg-z-surface p-3 text-left shadow-[0_18px_50px_-18px_rgb(13_27_46/0.28)] transition-[border-color] duration-200 focus-within:border-z-ink/50 dark:shadow-[0_18px_50px_-12px_rgb(0_0_0/0.7)]",
                className
            )}
        >
            <textarea
                ref={textareaRef}
                value={prompt}
                onChange={(event) => updateLandingPrompt({ prompt: event.target.value })}
                onKeyDown={(event) => {
                    if (event.key === "Enter" && !event.shiftKey && !event.nativeEvent.isComposing) {
                        event.preventDefault();
                        submit();
                    }
                }}
                onFocus={() => setIsFocused(true)}
                onBlur={() => setIsFocused(false)}
                aria-label="Describe the app you want to build"
                placeholder={PLACEHOLDERS[placeholderIndex]}
                rows={2}
                className="block min-h-16 w-full resize-none bg-transparent px-2 pt-1.5 text-base leading-relaxed text-z-ink caret-z-accent outline-none placeholder:text-z-muted sm:text-lg"
            />

            {files.length > 0 && (
                <AttachmentGroup className="gap-2 px-1 pt-2">
                    {files.map((file, index) => {
                        const isImage =
                            file.type.startsWith("image/") ||
                            /\.(png|jpe?g|webp|svg|gif)$/i.test(file.name);
                        const thumbnail =
                            file.url || (file.base64 ? `data:${file.type};base64,${file.base64}` : null);
                        return (
                            <Attachment key={`${file.name}-${index}`} size="sm" className="max-w-60">
                                <AttachmentMedia variant={isImage && thumbnail ? "image" : "icon"}>
                                    {isImage && thumbnail ? (
                                        // eslint-disable-next-line @next/next/no-img-element
                                        <img src={thumbnail} alt="" />
                                    ) : (
                                        <FileCode />
                                    )}
                                </AttachmentMedia>
                                <AttachmentContent>
                                    <AttachmentTitle title={file.name}>{file.name}</AttachmentTitle>
                                    <AttachmentDescription>{formatFileSize(file.size)}</AttachmentDescription>
                                </AttachmentContent>
                                <AttachmentActions>
                                    <AttachmentAction
                                        aria-label={`Remove ${file.name}`}
                                        onClick={() =>
                                            updateLandingPrompt((prev) => ({
                                                files: prev.files.filter((_, i) => i !== index),
                                            }))
                                        }
                                    >
                                        <X />
                                    </AttachmentAction>
                                </AttachmentActions>
                            </Attachment>
                        );
                    })}
                </AttachmentGroup>
            )}

            <div className="flex items-center gap-2 pt-2">
                {full && (
                    <>
                        <AttachmentPlusMenu
                            onSelectFiles={handleFilesSelected}
                            disabled={isAttaching}
                            isUploading={isAttaching}
                            canUploadImages={canUploadImages}
                            direction="down"
                            className="size-10 rounded-lg shadow-none"
                        />
                        <Toggle
                            variant="outline"
                            size="lg"
                            pressed={webSearch}
                            onPressedChange={(on) => updateLandingPrompt({ webSearch: on })}
                            title="Look up current facts before building"
                            className="gap-1.5 rounded-lg px-3 font-normal text-muted-foreground shadow-none hover:bg-transparent aria-pressed:border-z-accent aria-pressed:bg-z-accent/15 aria-pressed:text-z-accent-text"
                        >
                            <Globe />
                            Search
                        </Toggle>
                    </>
                )}
                <Button
                    size="lg"
                    onClick={submit}
                    aria-busy={waiting}
                    className="group ml-auto gap-2 rounded-lg bg-z-accent pr-3 pl-4 text-[15px] text-z-accent-ink hover:bg-z-accent-hover"
                >
                    Generate
                    {waiting ? (
                        <Spinner aria-hidden />
                    ) : (
                        <ArrowUp className="transition-transform duration-300 ease-out-expo group-hover:-translate-y-0.5" />
                    )}
                </Button>
            </div>
        </div>
    );
}
