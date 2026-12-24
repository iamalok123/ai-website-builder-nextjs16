"use client";

import { useEffect, useLayoutEffect, useRef, useState, type KeyboardEvent, type PointerEvent, type RefObject } from "react";
import { cn } from "@/lib/utils";
import { CHAT_MIN_WIDTH, chatWidthFromPointer, maxChatWidth } from "@/lib/chat-width";

const STORAGE_KEY = "zephyre-chat-width";
const KEY_STEP = 24;

interface ChatResizerProps {
    /** The row that holds both panels. It carries the `--chat-width` variable. */
    containerRef: RefObject<HTMLDivElement | null>;
    chatRef: RefObject<HTMLDivElement | null>;
    isOpen: boolean;
    onOpenChange: (open: boolean) => void;
}

/**
 * The line between chat and code. Drag it to resize, drag it to the left edge to hide
 * the chat, drag it back out to show it. The width lives in a CSS variable, so dragging
 * does not re-render the workspace.
 */
export function ChatResizer({ containerRef, chatRef, isOpen, onOpenChange }: ChatResizerProps) {
    const openRef = useRef(isOpen);
    const dragOffset = useRef<number | null>(null);
    const widthBeforeDrag = useRef("");
    const [dragging, setDragging] = useState(false);
    const [size, setSize] = useState({ now: 0, max: 100 });

    useLayoutEffect(() => {
        const saved = Number(localStorage.getItem(STORAGE_KEY));
        if (saved >= CHAT_MIN_WIDTH) containerRef.current?.style.setProperty("--chat-width", `${saved}px`);
    }, [containerRef]);

    useEffect(() => {
        openRef.current = isOpen;
    }, [isOpen]);

    // Reported to screen readers as the share of the window the chat takes.
    useEffect(() => {
        const chat = chatRef.current;
        const container = containerRef.current;
        if (!chat || !container || dragging) return;
        const read = () => {
            const total = container.clientWidth || 1;
            setSize({ now: Math.round((chat.offsetWidth / total) * 100), max: Math.round((maxChatWidth(total) / total) * 100) });
        };
        const observer = new ResizeObserver(read);
        observer.observe(chat);
        return () => observer.disconnect();
    }, [chatRef, containerRef, dragging]);

    const setOpen = (open: boolean) => {
        if (openRef.current === open) return;
        openRef.current = open;
        onOpenChange(open);
    };

    const setWidth = (width: number) => containerRef.current?.style.setProperty("--chat-width", `${Math.round(width)}px`);

    const save = () => {
        const width = parseInt(containerRef.current?.style.getPropertyValue("--chat-width") ?? "", 10);
        if (width) localStorage.setItem(STORAGE_KEY, String(width));
    };

    const start = (event: PointerEvent<HTMLDivElement>) => {
        if (event.button !== 0) return;
        event.currentTarget.setPointerCapture(event.pointerId);
        dragOffset.current = event.clientX - event.currentTarget.getBoundingClientRect().left;
        widthBeforeDrag.current = containerRef.current?.style.getPropertyValue("--chat-width") ?? "";
        setDragging(true);
    };

    const move = (event: PointerEvent<HTMLDivElement>) => {
        const container = containerRef.current;
        if (dragOffset.current === null || !container) return;
        const box = container.getBoundingClientRect();
        const width = chatWidthFromPointer(event.clientX - dragOffset.current - box.left, box.width);
        if (width !== null) setWidth(width);
        setOpen(width !== null);
    };

    const stop = () => {
        if (dragOffset.current === null) return;
        dragOffset.current = null;
        setDragging(false);
        // Hidden by dragging: it should come back at the width it had before.
        if (!openRef.current) containerRef.current?.style.setProperty("--chat-width", widthBeforeDrag.current);
        save();
    };

    const reset = () => {
        containerRef.current?.style.removeProperty("--chat-width");
        localStorage.removeItem(STORAGE_KEY);
        setOpen(true);
    };

    const onKeyDown = (event: KeyboardEvent<HTMLDivElement>) => {
        const total = containerRef.current?.clientWidth ?? 0;
        const max = maxChatWidth(total);
        // The target width, not the one on screen, which may still be animating.
        const target = parseInt(containerRef.current?.style.getPropertyValue("--chat-width") ?? "", 10);
        const current = openRef.current ? Math.min(max, target || chatRef.current?.offsetWidth || CHAT_MIN_WIDTH) : 0;
        if (event.key === "Enter") setOpen(!openRef.current);
        else if (event.key === "Home") setOpen(false);
        else if (event.key === "End") {
            setWidth(max);
            setOpen(true);
        } else if (event.key === "ArrowRight") {
            setWidth(openRef.current ? Math.min(max, current + KEY_STEP) : CHAT_MIN_WIDTH);
            setOpen(true);
        } else if (event.key === "ArrowLeft") {
            if (current <= CHAT_MIN_WIDTH) setOpen(false);
            else setWidth(Math.max(CHAT_MIN_WIDTH, current - KEY_STEP));
        } else return;
        event.preventDefault();
        save();
    };

    return (
        <div
            role="separator"
            aria-orientation="vertical"
            aria-label="Resize chat"
            aria-valuemin={0}
            aria-valuemax={size.max}
            aria-valuenow={isOpen ? size.now : 0}
            tabIndex={0}
            title="Drag to resize. Double-click to reset."
            data-dragging={dragging || undefined}
            onPointerDown={start}
            onPointerMove={move}
            onPointerUp={stop}
            onPointerCancel={stop}
            onLostPointerCapture={stop}
            onDoubleClick={reset}
            onKeyDown={onKeyDown}
            className={cn(
                "group/resizer relative z-20 hidden w-px shrink-0 cursor-col-resize touch-none bg-border outline-none select-none md:block",
                // Wider than it looks, so it is easy to grab.
                "before:absolute before:inset-y-0 before:-inset-x-1.5",
                "after:absolute after:inset-y-0 after:-inset-x-px after:bg-z-accent after:opacity-0 after:transition-opacity after:duration-150",
                "hover:after:opacity-100 focus-visible:after:opacity-100 data-dragging:after:opacity-100"
            )}
        >
            <span
                aria-hidden="true"
                className="absolute top-1/2 left-1/2 z-10 h-8 w-1.5 -translate-1/2 rounded-full border bg-muted-foreground/60 transition-colors group-hover/resizer:border-transparent group-hover/resizer:bg-z-accent group-focus-visible/resizer:bg-z-accent group-data-dragging/resizer:border-transparent group-data-dragging/resizer:bg-z-accent"
            />
        </div>
    );
}
