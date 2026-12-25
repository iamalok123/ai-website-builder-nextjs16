import { AuthCard } from "@/components/auth/AuthCard";

/** Google also brings people back here, with a reason, when confirming didn't work. */
export default async function ForgotPasswordPage({ searchParams }: { searchParams: Promise<{ error?: string | string[] }> }) {
    const { error } = await searchParams;
    return <AuthCard initialView="forgot" returnTo="/" errorCode={typeof error === "string" ? error : undefined} />;
}
