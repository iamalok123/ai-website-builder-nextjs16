import { AuthCard, ResetPasswordCard } from "@/components/auth/AuthCard";

type Search = Promise<{ token?: string; error?: string }>;

export default async function ResetPasswordPage({ searchParams }: { searchParams: Search }) {
    const { token } = await searchParams;
    if (!token) return <AuthCard initialView="forgot" returnTo="/" errorCode="expired_link" />;
    return <ResetPasswordCard token={token} />;
}
