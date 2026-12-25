import { redirect } from "next/navigation";

export default async function ForgotPasswordPage() {
    if (process.env.NEXT_PUBLIC_AUTH_PROVIDER !== "better-auth") redirect("/sign-in");
    const { AuthCard } = await import("@/components/auth/AuthCard");
    return <AuthCard initialView="forgot" returnTo="/" />;
}
