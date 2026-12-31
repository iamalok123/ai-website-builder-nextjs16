import type { AgentProcessData, AttachedFile, Message } from "@/types/workspace";

const MAX_PERSISTED_REASONING_CHARS = 12_000;
const MAX_PERSISTED_STEP_DETAIL_CHARS = 2_000;

export function sanitizeAgentProcess(
    processData: AgentProcessData | undefined
): AgentProcessData | undefined {
    if (!processData || typeof processData !== "object") return undefined;

    const steps = Array.isArray(processData.steps)
        ? processData.steps.slice(0, 40).map((s) => ({
              label: String(s.label || "").slice(0, 200),
              status: "done" as const,
              ...(s.kind ? { kind: s.kind } : {}),
              ...(s.meta
                  ? {
                        meta: {
                            ...s.meta,
                            ...(typeof s.meta.detail === "string"
                                ? { detail: s.meta.detail.slice(0, MAX_PERSISTED_STEP_DETAIL_CHARS) }
                                : {}),
                            ...(Array.isArray(s.meta.sources)
                                ? { sources: s.meta.sources.slice(0, 12) }
                                : {}),
                            ...(Array.isArray(s.meta.queries)
                                ? { queries: s.meta.queries.slice(0, 8) }
                                : {}),
                        },
                    }
                  : {}),
          }))
        : [];

    const plan = processData.plan
        ? {
              title: String(processData.plan.title || "Execution Plan").slice(0, 180),
              ...(processData.plan.description
                  ? { description: String(processData.plan.description).slice(0, 240) }
                  : {}),
              steps: Array.isArray(processData.plan.steps)
                  ? processData.plan.steps.slice(0, 16).map((st) => ({
                        id: String(st.id || ""),
                        title: String(st.title || "").slice(0, 200),
                        status: st.status === "error" ? ("error" as const) : ("done" as const),
                    }))
                  : [],
          }
        : undefined;

    return {
        mode: processData.mode || "generate",
        ...(plan ? { plan } : {}),
        steps,
        ...(typeof processData.reasoningText === "string" && processData.reasoningText.trim()
            ? {
                  reasoningText: processData.reasoningText
                      .trim()
                      .slice(0, MAX_PERSISTED_REASONING_CHARS),
              }
            : {}),
        ...(Array.isArray(processData.searchQueries) && processData.searchQueries.length > 0
            ? { searchQueries: processData.searchQueries.slice(0, 12) }
            : {}),
        ...(Array.isArray(processData.sources) && processData.sources.length > 0
            ? { sources: processData.sources.slice(0, 20) }
            : {}),
        ...(Array.isArray(processData.filesTouched) && processData.filesTouched.length > 0
            ? { filesTouched: processData.filesTouched.slice(0, 40) }
            : {}),
        ...(typeof processData.durationMs === "number"
            ? { durationMs: processData.durationMs }
            : {}),
        ...(Array.isArray(processData.modelAttempts) && processData.modelAttempts.length > 0
            ? {
                  modelAttempts: processData.modelAttempts.slice(0, 12).map((a) => ({
                      model: String(a.model).slice(0, 60),
                      outcome: String(a.outcome).slice(0, 40),
                      ms: Number(a.ms) || 0,
                  })),
              }
            : {}),
        ...(processData.stages && typeof processData.stages === "object"
            ? {
                  stages: Object.fromEntries(
                      Object.entries(processData.stages)
                          .filter(([k, v]) => typeof v === "number" && Number.isFinite(v) && k.length <= 40)
                          .slice(0, 24)
                  ),
              }
            : {}),
        ...(typeof processData.firstTokenMs === "number"
            ? { firstTokenMs: processData.firstTokenMs }
            : {}),
        ...(typeof processData.promptVersion === "string"
            ? { promptVersion: processData.promptVersion.slice(0, 40) }
            : {}),
        ...(typeof processData.modelUsed === "string"
            ? { modelUsed: processData.modelUsed }
            : {}),
        ...(typeof processData.thoughtsTokenCount === "number"
            ? { thoughtsTokenCount: processData.thoughtsTokenCount }
            : {}),
        ...(typeof processData.outputTokenCount === "number"
            ? { outputTokenCount: processData.outputTokenCount }
            : {}),
    };
}

/**
 * Strips heavy inline base64 payloads from attachment references so PostgreSQL
 * `Workspace.messages` and follow-up request bodies never hit multi-MB JSON limits.
 */
export function sanitizeAttachedFiles(
    files: AttachedFile[] | undefined,
    options: { dropAllBase64?: boolean } = {}
): AttachedFile[] | undefined {
    if (!Array.isArray(files) || files.length === 0) return files;
    return files.map((file) => {
        if (options.dropAllBase64 || file.url) {
            return {
                name: file.name,
                type: file.type,
                size: file.size,
                ...(file.url ? { url: file.url } : {}),
                ...(file.content !== undefined ? { content: file.content } : {}),
            };
        }
        return file;
    });
}

/**
 * Produces a lightweight copy of chat messages safe for PostgreSQL storage:
 * binary base64 blobs are stripped once generation finishes, leaving text and URLs intact.
 */
export function sanitizeMessagesForPersistence(messages: Message[]): Message[] {
    return messages.map((msg) => {
        const sanitizedFiles =
            msg.attachedFiles && msg.attachedFiles.length > 0
                ? sanitizeAttachedFiles(msg.attachedFiles, { dropAllBase64: true })
                : undefined;
        const sanitizedProcess = sanitizeAgentProcess(msg.agentProcess);

        if (!sanitizedFiles && !sanitizedProcess) {
            return msg;
        }
        return {
            ...msg,
            ...(sanitizedFiles ? { attachedFiles: sanitizedFiles } : {}),
            ...(sanitizedProcess ? { agentProcess: sanitizedProcess } : {}),
        };
    });
}

/**
 * Computes denormalized project list metadata so `/projects` never loads full JSONB history.
 */
export function extractWorkspaceMessageMeta(messages: Message[]): {
    firstPrompt: string | null;
    messageCount: number;
} {
    const firstUserMsg = messages.find(
        (m) => m.role === "user" && typeof m.content === "string" && m.content.trim().length > 0
    );
    return {
        firstPrompt: firstUserMsg ? firstUserMsg.content.slice(0, 120) : null,
        messageCount: messages.length,
    };
}
