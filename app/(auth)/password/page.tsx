import type { Metadata } from "next";
import { headers } from "next/headers";
import { redirect } from "next/navigation";
import { PasswordCard } from "@/components/auth/PasswordCard";
import { auth } from "@/lib/auth/server";
import { isAPIError } from "better-auth/api";
import { requireViewer } from "@/lib/auth/viewer";

export const metadata: Metadata = { title: "Password" };

export default async function PasswordPage() {
    const { email } = await requireViewer("/password");
    const { hasPassword, needsCurrent } = await auth.api.passwordStatus({ headers: await headers() }).catch((error: unknown) => {
        // This checks the database, so it notices a session that was ended on another device first.
        if (isAPIError(error) && error.statusCode === 401) redirect("/sign-in?next=%2Fpassword");
        throw error;
    });
    return <PasswordCard email={email} hasPassword={hasPassword} needsCurrent={needsCurrent} />;
}
