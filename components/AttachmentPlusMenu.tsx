"use client";

import { useCallback, useEffect, useRef } from "react";
import { CameraIcon, DatabaseIcon, FileCodeIcon, FileTextIcon, ImageIcon, PaperclipIcon, PlusIcon } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import {
    DropdownMenu,
    DropdownMenuContent,
    DropdownMenuGroup,
    DropdownMenuItem,
    DropdownMenuLabel,
    DropdownMenuSeparator,
    DropdownMenuShortcut,
    DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { Spinner } from "@/components/ui/spinner";
import { cn } from "@/lib/utils";

interface AttachmentPlusMenuProps {
    onSelectFiles: (files: File[]) => Promise<void> | void;
    disabled?: boolean;
    isUploading?: boolean;
    direction?: "up" | "down";
    className?: string;
}

const ALL_FILES = "image/*,.pdf,.txt,.md,.json,.csv,.js,.jsx,.ts,.tsx,.html,.css";

const FILE_KINDS = [
    { label: "Photos and mockups", types: "PNG, JPG, SVG", accept: "image/*", icon: ImageIcon },
    { label: "Documents", types: "PDF, TXT, MD", accept: ".pdf,.txt,.md,.markdown", icon: FileTextIcon },
    { label: "Code", types: "TSX, JSX, CSS", accept: ".tsx,.jsx,.ts,.js,.html,.css,.py,.sql", icon: FileCodeIcon },
    { label: "Data", types: "JSON, CSV", accept: ".json,.csv,.sql", icon: DatabaseIcon },
];

export function AttachmentPlusMenu({
    onSelectFiles,
    disabled = false,
    isUploading = false,
    direction = "up",
    className,
}: AttachmentPlusMenuProps) {
    const fileInputRef = useRef<HTMLInputElement>(null);
    const isDisabled = disabled || isUploading;

    const openPicker = useCallback((accept: string) => {
        const input = fileInputRef.current;
        if (!input) return;
        input.accept = accept;
        input.click();
    }, []);

    // Ctrl/Cmd+U opens the file picker from anywhere on the page.
    useEffect(() => {
        const handleKeyDown = (event: KeyboardEvent) => {
            if ((event.ctrlKey || event.metaKey) && event.key.toLowerCase() === "u") {
                event.preventDefault();
                if (!isDisabled) openPicker(ALL_FILES);
            }
        };
        window.addEventListener("keydown", handleKeyDown);
        return () => window.removeEventListener("keydown", handleKeyDown);
    }, [isDisabled, openPicker]);

    const handleTakeScreenshot = useCallback(async () => {
        try {
            if (typeof navigator !== "undefined" && navigator.mediaDevices?.getDisplayMedia) {
                const stream = await navigator.mediaDevices.getDisplayMedia({
                    video: true,
                });
                const video = document.createElement("video");
                video.srcObject = stream;
                await video.play();

                const canvas = document.createElement("canvas");
                canvas.width = video.videoWidth || 1280;
                canvas.height = video.videoHeight || 720;
                const ctx = canvas.getContext("2d");
                ctx?.drawImage(video, 0, 0, canvas.width, canvas.height);

                stream.getTracks().forEach((track) => track.stop());

                canvas.toBlob((blob) => {
                    if (blob) {
                        const file = new File([blob], `screenshot-${Date.now()}.png`, {
                            type: "image/png",
                        });
                        onSelectFiles([file]);
                        toast.success("Screenshot captured and attached");
                    }
                }, "image/png");
            } else {
                // Fallback to image selector
                if (fileInputRef.current) {
                    fileInputRef.current.accept = "image/*";
                    fileInputRef.current.click();
                }
            }
        } catch {
            // User cancelled screen capture or permission denied - fallback to image selector
            if (fileInputRef.current) {
                fileInputRef.current.accept = "image/*";
                fileInputRef.current.click();
            }
        }
    }, [onSelectFiles]);

    return (
        <>
            <input
                ref={fileInputRef}
                type="file"
                multiple
                accept={ALL_FILES}
                className="hidden"
                onChange={(event) => {
                    const files = Array.from(event.target.files ?? []);
                    event.target.value = "";
                    if (files.length > 0) onSelectFiles(files);
                }}
            />
            <DropdownMenu>
                <DropdownMenuTrigger
                    disabled={isDisabled}
                    render={<Button variant="outline" size="icon-sm" aria-label="Add attachments" className={cn(className)} />}
                >
                    {isUploading ? <Spinner /> : <PlusIcon />}
                </DropdownMenuTrigger>
                <DropdownMenuContent align="start" side={direction === "up" ? "top" : "bottom"} className="w-72 max-w-[calc(100vw-1.5rem)]">
                    <DropdownMenuGroup>
                        <DropdownMenuItem onClick={() => openPicker(ALL_FILES)}>
                            <PaperclipIcon />
                            Upload files
                            <DropdownMenuShortcut>Ctrl U</DropdownMenuShortcut>
                        </DropdownMenuItem>
                        <DropdownMenuItem onClick={handleTakeScreenshot}>
                            <CameraIcon />
                            Take a screenshot
                        </DropdownMenuItem>
                    </DropdownMenuGroup>
                    <DropdownMenuSeparator />
                    <DropdownMenuGroup>
                        <DropdownMenuLabel>Up to 10 MB each</DropdownMenuLabel>
                        {FILE_KINDS.map(({ label, types, accept, icon: Icon }) => (
                            <DropdownMenuItem key={label} onClick={() => openPicker(accept)}>
                                <Icon />
                                {label}
                                <span className="ml-auto text-xs text-muted-foreground">{types}</span>
                            </DropdownMenuItem>
                        ))}
                    </DropdownMenuGroup>
                </DropdownMenuContent>
            </DropdownMenu>
        </>
    );
}
