import type { Metadata } from "next";
import { headers } from "next/headers";
import { PasswordCard } from "@/components/auth/PasswordCard";
import { auth } from "@/lib/auth/server";
import { requireViewer } from "@/lib/auth/viewer";

export const metadata: Metadata = { title: "Password" };

export default async function PasswordPage() {
    const { email } = await requireViewer("/password");
    const { hasPassword, needsCurrent } = await auth.api.passwordStatus({ headers: await headers() });
    return <PasswordCard email={email} hasPassword={hasPassword} needsCurrent={needsCurrent} />;
}
