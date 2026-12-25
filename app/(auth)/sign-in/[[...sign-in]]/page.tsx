import { redirect } from "next/navigation";
import { getIdentity } from "@/lib/auth/viewer";
import { safeReturnPath } from "@/lib/auth/return-path";

type Search = Promise<{ next?: string; error?: string; reset?: string }>;

export default async function SignInPage({ searchParams }: { searchParams: Search }) {
    const { next, error, reset } = await searchParams;
    const returnTo = safeReturnPath(next, "/");

    if (process.env.NEXT_PUBLIC_AUTH_PROVIDER !== "better-auth") {
        const { SignIn } = await import("@clerk/nextjs");
        return <SignIn fallbackRedirectUrl={returnTo} signUpFallbackRedirectUrl={returnTo} />;
    }
    if (await getIdentity()) redirect(returnTo);
    const { AuthCard } = await import("@/components/auth/AuthCard");
    return <AuthCard initialView="sign-in" returnTo={returnTo} errorCode={error} passwordChanged={reset === "1"} />;
}
