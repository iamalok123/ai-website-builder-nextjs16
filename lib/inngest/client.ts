import { Inngest } from "inngest";

/**
 * Shared Inngest client.
 *
 * Production (Inngest Cloud) needs INNGEST_EVENT_KEY + INNGEST_SIGNING_KEY.
 * Local development uses the Inngest Dev Server: set INNGEST_DEV=1 and run
 *   npx --ignore-scripts=false inngest-cli@latest dev -u http://localhost:3000/api/inngest
 *
 * When neither is configured every helper here becomes a no-op, so the app keeps
 * working without Inngest.
 */
export const inngest = new Inngest({ id: "zephyre" });

export function isInngestDevMode(): boolean {
    const flag = process.env.INNGEST_DEV?.trim();
    return Boolean(flag && flag !== "0" && flag.toLowerCase() !== "false");
}

export function isInngestConfigured(): boolean {
    return isInngestDevMode() || Boolean(process.env.INNGEST_EVENT_KEY?.trim());
}

export type ZephyreEvent =
    | {
          name: "zephyre/generation.finished";
          data: {
              route: "gen-ai-code" | "improve";
              outcome: "committed" | "failed" | "aborted";
              requestId?: string | null;
              workspaceId?: string | null;
              userId: string;
              mode?: string;
              modelUsed?: string;
              durationMs: number;
              firstTokenMs?: number;
              modelAttempts?: Array<{ model: string; outcome: string; ms: number }>;
              stages?: Record<string, number>;
              outputTokenCount?: number;
              thoughtsTokenCount?: number;
              fileCount?: number;
              promptVersion?: string;
              error?: string;
          };
      }
    | {
          name: "zephyre/sandbox.started";
          data: {
              userId: string;
              workspaceId?: string | null;
              sandboxId: string;
              reusedWarm: boolean;
              needsNpmInstall: boolean;
              stack: string;
              timings: Record<string, number>;
          };
      }
    | {
          name: "zephyre/client.timing";
          data: {
              userId: string;
              workspaceId?: string | null;
              requestId?: string | null;
              marks: Record<string, number>;
          };
      };

const SEND_TIMEOUT_MS = 4_000;

/**
 * Sends an event without ever throwing or blocking the caller for long.
 * Payloads must stay well under Inngest's 256 KiB event limit: send ids and
 * metrics, never file contents.
 */
export async function sendInngestEvent(event: ZephyreEvent): Promise<boolean> {
    if (!isInngestConfigured()) return false;
    try {
        await Promise.race([
            inngest.send(event),
            new Promise((_, reject) =>
                setTimeout(() => reject(new Error("Inngest send timed out")), SEND_TIMEOUT_MS)
            ),
        ]);
        return true;
    } catch (err) {
        console.warn(`[inngest] Failed to send ${event.name}:`, err instanceof Error ? err.message : err);
        return false;
    }
}

/** Fire-and-forget variant for hot paths (streaming routes). */
export function emitInngestEvent(event: ZephyreEvent): void {
    void sendInngestEvent(event);
}
