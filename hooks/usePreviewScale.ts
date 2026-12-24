import { useCallback, useEffect, useState, type RefObject } from "react";
import { previewScale } from "@/lib/preview-scale";

/** Keeps the app the size of its frame in browser device simulators. See `previewScale`. */
export function usePreviewScale(iframeRef: RefObject<HTMLIFrameElement | null>) {
    const [scale, setScale] = useState(1);

    const reportSize = useCallback(
        (reported: { width?: unknown; height?: unknown }) => {
            const frame = iframeRef.current;
            // Hidden behind another tab: nothing to measure, keep what we know.
            if (!frame?.clientWidth) return;
            const next = previewScale({ width: frame.clientWidth, height: frame.clientHeight }, reported);
            // Sizes are whole pixels, so the ratio wobbles a little. Chasing that would never settle.
            setScale((current) => (next !== 1 && Math.abs(next - current) < current * 0.02 ? current : next));
        },
        [iframeRef]
    );

    // Chrome draws at most 1.3 times the page's own viewport of an embedded page. The
    // styles for `data-preview-scale` in globals.css make that viewport large enough.
    useEffect(() => {
        if (scale <= 1) return;
        const root = document.documentElement;
        root.dataset.previewScale = "";
        root.style.setProperty("--preview-scale", String(scale));
        // The larger viewport must not let the page itself be dragged around.
        const view = window.visualViewport;
        const stay = () => {
            // scrollTo() cannot move the visual viewport, scrollIntoView() can.
            if (view && (view.pageLeft || view.pageTop)) document.body.scrollIntoView({ behavior: "instant", block: "start", inline: "start" });
        };
        const events = ["scroll", "scrollend"];
        events.forEach((name) => {
            view?.addEventListener(name, stay);
            window.addEventListener(name, stay);
        });
        return () => {
            events.forEach((name) => {
                view?.removeEventListener(name, stay);
                window.removeEventListener(name, stay);
            });
            delete root.dataset.previewScale;
            root.style.removeProperty("--preview-scale");
        };
    }, [scale]);

    return { scale, reportSize };
}
