"use client";

import { CreditCardIcon, FolderIcon, LogOutIcon, ReceiptTextIcon, UserIcon } from "lucide-react";
import Link from "next/link";
import { useSession } from "@/components/auth/session-context";
import { PlanBadge } from "@/components/PlanBadge";
import { Avatar, AvatarFallback, AvatarImage } from "@/components/ui/avatar";
import {
    DropdownMenu,
    DropdownMenuContent,
    DropdownMenuGroup,
    DropdownMenuItem,
    DropdownMenuSeparator,
    DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { useAccount } from "@/lib/account-store";
import { openBillingPortal } from "@/lib/billing/client";
import { openPricing } from "@/lib/pricing-dialog";

export function UserMenu() {
    const { name, email, imageUrl, signOut, manageAccount } = useSession();
    const { plan, hasBilling } = useAccount(true);

    return (
        <DropdownMenu>
            <DropdownMenuTrigger
                aria-label="Open account menu"
                className="shrink-0 cursor-pointer rounded-full outline-none focus-visible:ring-3 focus-visible:ring-ring/50"
            >
                <Avatar>
                    {imageUrl ? <AvatarImage src={imageUrl} alt="" referrerPolicy="no-referrer" /> : null}
                    <AvatarFallback>{(name || email || "?").charAt(0).toUpperCase()}</AvatarFallback>
                </Avatar>
            </DropdownMenuTrigger>
            <DropdownMenuContent align="end" className="w-64">
                <div className="flex items-start justify-between gap-3 px-2 py-2">
                    <div className="min-w-0">
                        <p className="truncate text-sm font-medium">{name || "Your account"}</p>
                        <p className="truncate text-xs text-muted-foreground">{email}</p>
                    </div>
                    {plan ? <PlanBadge plan={plan} /> : null}
                </div>
                <DropdownMenuSeparator />
                <DropdownMenuGroup>
                    <DropdownMenuItem render={<Link href="/projects" />}>
                        <FolderIcon />
                        Projects
                    </DropdownMenuItem>
                    <DropdownMenuItem onClick={() => openPricing()}>
                        <CreditCardIcon />
                        Plans and credits
                    </DropdownMenuItem>
                    {hasBilling ? (
                        <DropdownMenuItem onClick={() => void openBillingPortal()}>
                            <ReceiptTextIcon />
                            Billing and invoices
                        </DropdownMenuItem>
                    ) : null}
                    {manageAccount ? (
                        <DropdownMenuItem onClick={manageAccount}>
                            <UserIcon />
                            Account settings
                        </DropdownMenuItem>
                    ) : null}
                </DropdownMenuGroup>
                <DropdownMenuSeparator />
                <DropdownMenuGroup>
                    <DropdownMenuItem onClick={() => void signOut()}>
                        <LogOutIcon />
                        Sign out
                    </DropdownMenuItem>
                </DropdownMenuGroup>
            </DropdownMenuContent>
        </DropdownMenu>
    );
}
