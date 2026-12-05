"use client";

import { useRouter } from "next/navigation";
import { SignInButton, useAuth } from "@clerk/nextjs";
import { ChevronRight } from "lucide-react";
import { Button } from "@/components/ui/button";

export function CtaActions() {
    const { isSignedIn, isLoaded } = useAuth();
    const router = useRouter();

    if (isSignedIn) {
        return (
            <Button
                size="lg"
                onClick={() => router.push("/workspace")}
                className="h-12 rounded-xl bg-linear-to-r from-orange-500 via-amber-500 to-orange-600 hover:from-orange-600 hover:to-amber-600 text-white font-bold text-sm px-7 shadow-lg shadow-orange-500/25 hover:shadow-orange-500/40 hover:scale-[1.02] active:scale-[0.98] transition-all cursor-pointer flex items-center justify-center gap-2 border-0"
            >
                Get Started
                <ChevronRight className="h-4 w-4" />
            </Button>
        );
    }

    if (!isLoaded) {
        return (
            <Button
                size="lg"
                disabled
                className="h-12 rounded-xl bg-linear-to-r from-orange-500/50 via-amber-500/50 to-orange-600/50 text-white font-bold text-sm px-7 shadow-lg opacity-70 border-0 cursor-wait flex items-center justify-center gap-2"
            >
                Get Started
                <ChevronRight className="h-4 w-4" />
            </Button>
        );
    }

    return (
        <SignInButton mode="modal">
            <Button
                size="lg"
                className="h-12 rounded-xl bg-linear-to-r from-orange-500 via-amber-500 to-orange-600 hover:from-orange-600 hover:to-amber-600 text-white font-bold text-sm px-7 shadow-lg shadow-orange-500/25 hover:shadow-orange-500/40 hover:scale-[1.02] active:scale-[0.98] transition-all cursor-pointer flex items-center justify-center gap-2 border-0"
            >
                Get Started
                <ChevronRight className="h-4 w-4" />
            </Button>
        </SignInButton>
    );
}
