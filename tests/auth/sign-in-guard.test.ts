import { beforeEach, describe, expect, it, vi } from "vitest";
import { errorText } from "@/components/auth/AuthForm";
import { resetRateLimits } from "@/lib/rate-limit";

const handler = vi.fn(async () => Response.json({}, { status: 401 }));
vi.mock("@/lib/auth/server", () => ({ auth: { handler } }));
const { POST } = await import("@/app/api/auth/[...all]/route");

const guess = (email: string, i: number, path = "sign-in/email", type = "application/json") =>
    POST(
        new Request(`http://localhost/api/auth/${path}`, {
            method: "POST",
            headers: { "content-type": type, "x-forwarded-for": `10.0.${i % 250}.1` },
            body: JSON.stringify({ email, password: `guess ${i}` }),
        })
    );

describe("password guessing from many addresses", () => {
    beforeEach(resetRateLimits);

    it("runs out per account, however the email is written, and leaves other accounts alone", async () => {
        for (let i = 0; i < 100; i++) expect((await guess(i % 2 ? "Ann@Example.test " : "ann@example.test", i)).status).toBe(401);
        const refused = await guess("ann@example.test", 100);
        expect(refused.status).toBe(429);
        expect(errorText({ status: 429, code: (await refused.json()).code })).toContain("Continue with Google");
        expect((await guess("bob@example.test", 1)).status).toBe(401);
        // Google goes on, so the owner is never locked out.
        expect((await guess("ann@example.test", 1, "sign-in/social")).status).toBe(401);
    });

    it("can't be passed by sending a form", async () => {
        expect((await guess("ann@example.test", 1, "sign-in/email", "application/x-www-form-urlencoded")).status).toBe(415);
    });
});
