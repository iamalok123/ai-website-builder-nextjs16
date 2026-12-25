import { redirect } from "next/navigation";

type Search = Promise<{ token?: string; error?: string }>;

export default async function ResetPasswordPage({ searchParams }: { searchParams: Search }) {
    if (process.env.NEXT_PUBLIC_AUTH_PROVIDER !== "better-auth") redirect("/sign-in");
    const { token } = await searchParams;
    const { AuthCard, ResetPasswordCard } = await import("@/components/auth/AuthCard");
    if (!token) return <AuthCard initialView="forgot" returnTo="/" errorCode="expired_link" />;
    return <ResetPasswordCard token={token} />;
}
