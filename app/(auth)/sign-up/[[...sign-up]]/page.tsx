import { redirect } from "next/navigation";
import { AuthCard } from "@/components/auth/AuthCard";
import { getIdentity } from "@/lib/auth/viewer";
import { safeReturnPath } from "@/lib/auth/return-path";

export default async function SignUpPage({ searchParams }: { searchParams: Promise<{ next?: string }> }) {
    const returnTo = safeReturnPath((await searchParams).next, "/");

    if (await getIdentity()) redirect(returnTo);
    return <AuthCard initialView="sign-up" returnTo={returnTo} />;
}
