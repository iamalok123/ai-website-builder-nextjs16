import { redirect } from "next/navigation";
import { getIdentity } from "@/lib/auth/viewer";
import { safeReturnPath } from "@/lib/auth/return-path";

export default async function SignUpPage({ searchParams }: { searchParams: Promise<{ next?: string }> }) {
    const returnTo = safeReturnPath((await searchParams).next, "/");

    if (process.env.NEXT_PUBLIC_AUTH_PROVIDER !== "better-auth") {
        const { SignUp } = await import("@clerk/nextjs");
        return <SignUp fallbackRedirectUrl={returnTo} signInFallbackRedirectUrl={returnTo} />;
    }
    if (await getIdentity()) redirect(returnTo);
    const { AuthCard } = await import("@/components/auth/AuthCard");
    return <AuthCard initialView="sign-up" returnTo={returnTo} />;
}
