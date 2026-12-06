import { clerkSetup } from "@clerk/testing/playwright";
import { test as setup } from "@playwright/test";

setup.describe.configure({ mode: "serial" });

setup("initialize Clerk testing token", async () => {
    const pk = process.env.NEXT_PUBLIC_CLERK_PUBLISHABLE_KEY || "";
    const sk = process.env.CLERK_SECRET_KEY || "";

    if (!pk.startsWith("pk_test_") || !sk) {
        return;
    }

    await clerkSetup();
});
