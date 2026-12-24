import { test, expect } from "@playwright/test";
import { clerk } from "@clerk/testing/playwright";

async function resolveClerkTestEmail(): Promise<string | null> {
    if (process.env.CLERK_E2E_USER_EMAIL) {
        return process.env.CLERK_E2E_USER_EMAIL;
    }
    const pk = process.env.NEXT_PUBLIC_CLERK_PUBLISHABLE_KEY || "";
    const sk = process.env.CLERK_SECRET_KEY || "";
    if (!pk.startsWith("pk_test_") || !sk) {
        return null;
    }

    try {
        const { createClerkClient } = await import("@clerk/backend");
        const client = createClerkClient({ secretKey: sk });
        const list = await client.users.getUserList({ limit: 5 });
        for (const user of list.data) {
            const email = user.emailAddresses?.[0]?.emailAddress;
            if (email) return email;
        }
    } catch {
        // Skip auth flow when Clerk test API is unavailable
    }
    return null;
}

test.describe("Zephyre Critical Smoke Flows (Mocked External Providers)", () => {
    test("landing page renders the ribbon, switches theme, fills prompt input, exposes healthy API, and guards /workspace", async ({
        page,
        request,
    }) => {
        test.setTimeout(60_000);
        const consoleErrors: string[] = [];
        page.on("pageerror", (err) => consoleErrors.push(err.message));

        await page.goto("/");

        await expect(
            page.getByRole("heading", { name: /Turn a sentence\s+into a working app/i })
        ).toBeVisible();

        // The decorative ribbon is a single <canvas>
        await expect(page.locator("section#hero canvas")).toBeVisible();

        const textarea = page.locator("section#hero textarea").first();
        await textarea.fill("Build a minimalist SaaS KPI dashboard");
        await expect(textarea).toHaveValue("Build a minimalist SaaS KPI dashboard");

        const searchBtn = page.locator("section#hero").getByRole("button", { name: /^Search$/i });
        await expect(searchBtn).toHaveAttribute("aria-pressed", "false");
        await searchBtn.click();
        await expect(searchBtn).toHaveAttribute("aria-pressed", "true");

        // The visitor's theme choice applies at once and survives a reload
        const html = page.locator("html");
        const themeButton = page.getByRole("button", { name: /light and dark theme/i });
        const startedDark = /\bdark\b/.test((await html.getAttribute("class")) ?? "");
        const chosen = startedDark ? /\blight\b/ : /\bdark\b/;
        await themeButton.click();
        await expect(html).toHaveClass(chosen);
        await page.reload();
        await expect(html).toHaveClass(chosen);

        const healthRes = await request.get("/api/health");
        expect(healthRes.status()).toBe(200);
        const healthBody = await healthRes.json();
        expect(healthBody.status).toBe("ok");

        // Unauthenticated visitors to /workspace must not remain on /workspace
        await page.goto("/workspace");
        await expect(page).not.toHaveURL(/\/workspace$/);

        expect(consoleErrors).toEqual([]);
    });

    test("authenticated user runs mocked prompt -> streaming code -> live preview iframe -> history menu", async ({
        page,
        baseURL,
    }) => {
        test.setTimeout(60_000);
        const emailAddress = await resolveClerkTestEmail();
        test.skip(
            !emailAddress,
            "Requires Clerk test keys (pk_test_*/CLERK_SECRET_KEY) and at least one test user"
        );

        const appFiles = {
            "/src/components/TimerDisplay.jsx": {
                code: "export default function TimerDisplay() {\n  return <div data-testid='timer-badge'>25:00 Focus</div>;\n}\n",
            },
            "/src/App.jsx": {
                code: "import TimerDisplay from './components/TimerDisplay';\nexport default function App() {\n  return <main><h1>Mocked Pomodoro Timer Running</h1><TimerDisplay /></main>;\n}\n",
            },
            "/src/main.jsx": {
                code: "import React from 'react';\nimport App from './App.jsx';\n",
            },
            "/index.html": {
                code: "<!DOCTYPE html><html><body><div id='root'></div></body></html>",
            },
            "/package.json": {
                code: JSON.stringify({
                    name: "pomodoro-app",
                    type: "module",
                    dependencies: { react: "^19.0.0", "react-dom": "^19.0.0" },
                }),
            },
        };

        const mockFileData = {
            title: "Pomodoro Timer",
            dependencies: { react: "^19.0.0", "react-dom": "^19.0.0" },
            files: appFiles,
        };

        const mockSnapshots = [
            {
                id: "snap_e2e_v2",
                version: 2,
                source: "generate",
                summary: "Added TimerDisplay component",
                title: "Pomodoro Timer",
                createdAt: "2026-12-06T12:00:00.000Z",
            },
            {
                id: "snap_e2e_v1",
                version: 1,
                source: "generate",
                summary: "Initial Pomodoro scaffold",
                title: "Pomodoro Timer",
                createdAt: "2026-12-06T11:55:00.000Z",
            },
        ];

        let markWarmSeen: (() => void) | null = null;
        const warmSeenPromise = new Promise<void>((resolve) => {
            markWarmSeen = resolve;
        });

        // Intercept AI code generation SSE without calling Gemini or touching credits
        await page.route("**/api/gen-ai-code", async (route) => {
            const sseFrames = [
                { type: "status", message: "Designing timer architecture…" },
                {
                    type: "file",
                    path: "/src/components/TimerDisplay.jsx",
                    code: appFiles["/src/components/TimerDisplay.jsx"].code,
                },
                {
                    type: "file",
                    path: "/src/App.jsx",
                    code: appFiles["/src/App.jsx"].code,
                },
                {
                    type: "done",
                    workspaceId: "e2e_mock_ws",
                    version: 2,
                    snapshots: mockSnapshots,
                    assistantMessage: "Built your minimalist Pomodoro timer with custom focus intervals.",
                    fileData: mockFileData,
                    creditsRemaining: 9,
                },
            ]
                .map((evt) => `data: ${JSON.stringify(evt)}\n\n`)
                .join("");

            // Let React commit isGenerating=true so speculative warm fires naturally before SSE finishes
            await Promise.race([
                warmSeenPromise,
                new Promise<void>((resolve) => setTimeout(resolve, 3000)),
            ]);
            await route.fulfill({
                status: 200,
                contentType: "text/event-stream; charset=utf-8",
                body: sseFrames,
            });
        });

        // Intercept E2B sandbox lifecycle APIs (speculative warm + start) without provisioning any microVM
        const previewProxyPath = "/api/sandbox/proxy/e2e_mock_sb/";
        const previewFullUrl = `${baseURL}${previewProxyPath}`;
        const sandboxActionsSeen: string[] = [];
        await page.route("**/api/sandbox", async (route) => {
            const reqJson = route.request().postDataJSON() as { action?: string } | null;
            const action = reqJson?.action || "start";
            sandboxActionsSeen.push(action);

            if (action === "warm") {
                await route.fulfill({
                    status: 200,
                    contentType: "application/json",
                    body: JSON.stringify({
                        success: true,
                        sandboxId: "e2e_mock_sb",
                        warmed: true,
                    }),
                });
                markWarmSeen?.();
                return;
            }

            await route.fulfill({
                status: 200,
                contentType: "application/json",
                body: JSON.stringify({
                    success: true,
                    sandboxId: "e2e_mock_sb",
                    previewUrl: previewFullUrl,
                    proxyUrl: previewProxyPath,
                    isPublic: true,
                    healthy: true,
                    backendError: null,
                }),
            });
        });

        // Serve a synthetic live preview HTML page inside the workspace iframe
        await page.route("**/api/sandbox/proxy/e2e_mock_sb/**", async (route) => {
            await route.fulfill({
                status: 200,
                contentType: "text/html; charset=utf-8",
                body: "<!DOCTYPE html><html><body><main><h1>Mocked Pomodoro Timer Running</h1></main></body></html>",
            });
        });

        await page.goto("/");
        await clerk.signIn({
            page,
            emailAddress: emailAddress!,
        });

        await page.goto("/");
        const promptInput = page.locator("section#hero textarea").first();
        await promptInput.fill("Build a minimalist Pomodoro timer");
        await page.locator("section#hero").getByRole("button", { name: /^Generate$/i }).click();

        await expect(page).toHaveURL(/\/workspace\?id=e2e_mock_ws/, { timeout: 25_000 });

        // Assistant response from mocked SSE done frame should render in chat pane
        await expect(
            page.getByText(/Built your minimalist Pomodoro timer/i)
        ).toBeVisible();

        // Live preview iframe renders mocked HTML document from proxy route
        const previewFrame = page.frameLocator('iframe[title="Pomodoro Timer"]');
        await expect(
            previewFrame.getByRole("heading", { name: /Mocked Pomodoro Timer Running/i })
        ).toBeVisible({ timeout: 15_000 });
        expect(sandboxActionsSeen).toContain("warm");
        expect(sandboxActionsSeen).toContain("start");
        await expect(
            page.getByRole("button", { name: /Polish UI/i })
        ).toBeVisible();

        // On a phone the preview toolbar must fit without buttons covering each other
        const desktopSize = page.viewportSize()!;
        await page.setViewportSize({ width: 360, height: 800 });
        await expect(page.getByRole("button", { name: "Export ZIP" })).toBeInViewport({ ratio: 1 });
        const overlaps = await page.evaluate(() => {
            const bar = document.querySelector("[role=tablist]")!.parentElement!.parentElement!;
            const boxes = [...bar.querySelectorAll<HTMLElement>("button, a")]
                .filter((el) => el.offsetParent)
                .map((el) => el.getBoundingClientRect())
                .sort((a, b) => a.left - b.left);
            return boxes.filter((box, i) => i > 0 && box.left < boxes[i - 1].right - 0.5).length;
        });
        expect(overlaps).toBe(0);
        await page.setViewportSize(desktopSize);

        // The line between chat and code: drag to resize, stop at 45%, drag left to hide
        const divider = page.getByRole("separator", { name: "Resize chat" });
        const composer = page.locator("textarea").first();
        const dragDivider = async (x: number) => {
            const box = (await divider.boundingBox())!;
            await page.mouse.move(box.x, 300);
            await page.mouse.down();
            await page.mouse.move(x, 300, { steps: 8 });
            await page.mouse.up();
        };
        const dividerX = async () => Math.round((await divider.boundingBox())!.x);
        await dragDivider(500);
        await expect.poll(dividerX).toBe(500);
        await dragDivider(desktopSize.width - 40);
        await expect.poll(dividerX).toBe(Math.round(desktopSize.width * 0.45));
        await dragDivider(20);
        await expect.poll(dividerX).toBe(0);
        await expect(composer).toBeHidden();
        await dragDivider(420);
        await expect.poll(dividerX).toBe(420);
        await expect(composer).toBeVisible();

        // The workspace follows the same light/dark choice as the landing page
        const html = page.locator("html");
        const wasDark = /\bdark\b/.test((await html.getAttribute("class")) ?? "");
        await page.getByRole("button", { name: /light and dark theme/i }).click();
        await expect(html).toHaveClass(wasDark ? /\blight\b/ : /\bdark\b/);

        // Switch to Code tab and verify incrementally streamed component file and converged CodeMirror text
        await page.getByRole("tab", { name: /Code/i }).click();
        const timerFileBtn = page.getByText("TimerDisplay.jsx").first();
        await expect(timerFileBtn).toBeVisible();
        await timerFileBtn.click();
        await expect(page.locator(".cm-content")).toContainText("25:00 Focus", {
            timeout: 10_000,
        });

        // Open History dropdown and verify snapshot checkpoints are rendered
        await page.getByRole("button", { name: /History/i }).click();
        await expect(page.getByText("v2 · generate")).toBeVisible();
        await expect(page.getByText("v1 · generate")).toBeVisible();

        // Verify /projects page renders cleanly while signed in
        await page.goto("/projects");
        await expect(page).toHaveURL(/\/projects/);
        await expect(page.getByRole("heading", { name: /Your projects/i })).toBeVisible();
        await expect(html).toHaveClass(wasDark ? /\blight\b/ : /\bdark\b/);
    });
});
