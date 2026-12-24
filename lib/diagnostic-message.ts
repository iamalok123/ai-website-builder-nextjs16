import { isDiagnosticPrompt } from "@/lib/error-fixer";
import type { Message } from "@/types/workspace";

/** True for the requests the app writes itself when it asks for an error to be fixed. */
export function isFixRequestMessage(msg: Pick<Message, "content" | "displayContent">): boolean {
    return isDiagnosticPrompt(msg.content) || Boolean(msg.displayContent?.startsWith("🔧 Fix"));
}

export interface DiagnosticDetails {
    category: string;
    filePath: string;
    lineCol: string;
    message: string;
}

export function getDiagnosticDetails(msg: Pick<Message, "content" | "displayContent">): DiagnosticDetails {
    let rawLoc = "";
    let category = "Runtime";
    let errorMsg = "";

    const content = msg.content || "";
    const displayContent = msg.displayContent || "";

    if (content.includes("Location:") || content.includes("🚨 DIAGNOSTIC ERROR REPORT")) {
        const locM = content.match(/Location:\s*([^\n]+)/i);
        const catM = content.match(/Category:\s*([^\n]+)/i);
        const errM = content.match(/Error Message:\s*([^\n]+)/i);
        if (locM) rawLoc = locM[1].trim();
        if (catM) category = catM[1].trim();
        if (errM) errorMsg = errM[1].trim();
    }

    if ((!rawLoc || !errorMsg) && displayContent.startsWith("🔧 Fix")) {
        const fixPrefix = displayContent.match(/^🔧\s*Fix\s+(?:(compile|runtime)\s+error\s+in\s+)?/i);
        if (fixPrefix) {
            if (fixPrefix[1]) category = fixPrefix[1];
            const rest = displayContent.slice(fixPrefix[0].length);
            const colonIdx = rest.search(/:\s+(?!\d+)/);
            if (colonIdx !== -1) {
                if (!rawLoc) rawLoc = rest.slice(0, colonIdx).trim();
                if (!errorMsg) errorMsg = rest.slice(colonIdx + 1).trim();
            } else {
                const simpleIdx = rest.indexOf(": ");
                if (simpleIdx !== -1) {
                    if (!rawLoc) rawLoc = rest.slice(0, simpleIdx).trim();
                    if (!errorMsg) errorMsg = rest.slice(simpleIdx + 2).trim();
                } else if (!errorMsg) {
                    errorMsg = rest.trim();
                }
            }
        }
    }

    if (!errorMsg && displayContent) {
        errorMsg = displayContent.replace(/^🔧\s*Fix\s+/i, "");
    }

    let filePath = "Application";
    let lineCol = "";
    if (rawLoc) {
        let s = rawLoc.trim();
        // Remove E2B or external host / origin
        s = s.replace(/^https?:\/\/[^\/]+\//, "");
        // Remove container app prefix
        s = s.replace(/^\/?home\/user\/app\//, "");
        s = s.replace(/^\/+/, "");
        // Remove query parameters
        s = s.replace(/\?[a-zA-Z0-9_=&.-]+/, "");

        const parenM = s.match(/\((?:Line\s*(\d+))?(?:,?\s*Column\s*(\d+))?\)/i);
        if (parenM) {
            const l = parenM[1];
            const c = parenM[2];
            if (l && c) lineCol = `L${l}:${c}`;
            else if (l) lineCol = `L${l}`;
            s = s.replace(parenM[0], "").trim();
        } else {
            const colonM = s.match(/:(\d+)(?::(\d+))?$/);
            if (colonM) {
                const l = colonM[1];
                const c = colonM[2];
                if (l && c) lineCol = `L${l}:${c}`;
                else if (l) lineCol = `L${l}`;
                s = s.slice(0, colonM.index).trim();
            }
        }
        s = s.replace(/[:,\s]+$/, "");
        filePath = s || "Application";
    }

    let cleanMsg = errorMsg.replace(/^\[plugin:[^\]]+\]\s*(?:\/home\/user\/app\/|\/)?(?:[^\s:]+:\s*)?/i, "");
    cleanMsg = cleanMsg.replace(/^[%:\s]+/, "").trim();

    return {
        category: category.toLowerCase().includes("compile") ? "Compile Error" : "Runtime Error",
        filePath,
        lineCol,
        message: cleanMsg || errorMsg || "Exception detected during execution",
    };
}
