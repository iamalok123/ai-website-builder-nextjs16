import { aj, classifyArcjetDenial, warnIfArcjetUnconfigured } from "@/lib/arcjet";

export interface ArcjetGuardOptions {
    req: Request;
    userId: string;
    workspaceId?: string | null;
    promptText: string;
    contextLabel: string;
    extraPayload?: Record<string, unknown>;
}

/**
 * Runs unified Arcjet protection (per-user token bucket rate limiting,
 * prompt injection detection, and credential leak scanning), failing open cleanly on SDK timeouts.
 */
export async function checkArcjetProtection(
    options: ArcjetGuardOptions
): Promise<Response | null> {
    const { req, userId, workspaceId, promptText, contextLabel, extraPayload } = options;
    warnIfArcjetUnconfigured(contextLabel);

    if (!process.env.ARCJET_KEY) {
        return null;
    }

    try {
        const arcjetReq = new Request(req.url, {
            method: req.method,
            headers: req.headers,
            body: JSON.stringify({
                workspaceId: workspaceId ?? null,
                userId,
                ...(extraPayload || {}),
            }),
        });

        const decision = await aj.protect(arcjetReq, {
            requested: 1,
            userId,
            detectPromptInjectionMessage: promptText,
            sensitiveInfoValue: promptText,
        });

        if (decision.isErrored?.()) {
            console.warn(`[${contextLabel}] Arcjet errored, failing open:`, decision.reason);
            return null;
        }

        if (decision.isDenied()) {
            const denial = classifyArcjetDenial(decision);
            return Response.json(
                { message: denial.message, reason: denial.reasonType },
                { status: denial.status }
            );
        }
    } catch (err) {
        console.warn(`[${contextLabel}] Arcjet protect threw, failing open:`, err);
    }

    return null;
}
