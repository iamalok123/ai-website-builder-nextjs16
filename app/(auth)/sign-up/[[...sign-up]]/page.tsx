import { redirect } from "next/navigation";
import { AuthCard } from "@/components/auth/AuthCard";
import { hasLiveSession } from "@/lib/auth/viewer";
import { safeReturnPath } from "@/lib/auth/return-path";

export default async function SignUpPage({ searchParams }: { searchParams: Promise<{ next?: string }> }) {
    const returnTo = safeReturnPath((await searchParams).next, "/");

    if (await hasLiveSession()) redirect(returnTo);
    return <AuthCard initialView="sign-up" returnTo={returnTo} />;
}
