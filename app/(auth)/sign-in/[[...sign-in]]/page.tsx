import { redirect } from "next/navigation";
import { AuthCard } from "@/components/auth/AuthCard";
import { hasLiveSession } from "@/lib/auth/viewer";
import { safeReturnPath } from "@/lib/auth/return-path";

type Search = Promise<{ next?: string; error?: string }>;

export default async function SignInPage({ searchParams }: { searchParams: Search }) {
    const { next, error } = await searchParams;
    const returnTo = safeReturnPath(next, "/");

    if (await hasLiveSession()) redirect(returnTo);
    return <AuthCard initialView="sign-in" returnTo={returnTo} errorCode={error} />;
}
