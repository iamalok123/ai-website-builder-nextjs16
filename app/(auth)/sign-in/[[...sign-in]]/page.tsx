import { redirect } from "next/navigation";
import { AuthCard } from "@/components/auth/AuthCard";
import { getIdentity } from "@/lib/auth/viewer";
import { safeReturnPath } from "@/lib/auth/return-path";

type Search = Promise<{ next?: string; error?: string; reset?: string }>;

export default async function SignInPage({ searchParams }: { searchParams: Search }) {
    const { next, error, reset } = await searchParams;
    const returnTo = safeReturnPath(next, "/");

    if (await getIdentity()) redirect(returnTo);
    return <AuthCard initialView="sign-in" returnTo={returnTo} errorCode={error} passwordChanged={reset === "1"} />;
}
