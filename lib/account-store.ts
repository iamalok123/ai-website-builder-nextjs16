"use client";

import { useEffect, useSyncExternalStore } from "react";
import { getUserCreditInfo, type UserCreditInfo } from "@/actions/user";

/**
 * The signed-in person's plan and credits, shared by the header, the workspace and the
 * pricing window. One request fills it, and every finished build updates it.
 */
type AccountState = Partial<UserCreditInfo>;

const EMPTY: AccountState = {};
let state = EMPTY;
let loaded = false;
let loading: Promise<void> | null = null;
/** Goes up when the person changes, so a late answer about somebody else is thrown away. */
let person = 0;
/** Waits before asking again. Without the answer, the plan buttons stay locked. */
const RETRY_MS = [2_000, 6_000, 15_000];
const listeners = new Set<() => void>();

const subscribe = (listener: () => void) => {
    listeners.add(listener);
    return () => {
        listeners.delete(listener);
    };
};

export function publishAccount(patch: AccountState) {
    state = { ...state, ...patch };
    listeners.forEach((listener) => listener());
}

/** Forgets the person who was signed in. */
export function clearAccount() {
    person++;
    loaded = false;
    loading = null;
    state = EMPTY;
    listeners.forEach((listener) => listener());
}

async function load(): Promise<void> {
    const asked = person;
    for (let attempt = 0; ; attempt++) {
        const info = await getUserCreditInfo().catch(() => null);
        if (asked !== person) return;
        if (info) {
            loaded = true;
            publishAccount(info);
            return;
        }
        if (attempt >= RETRY_MS.length) return;
        await new Promise((resolve) => setTimeout(resolve, RETRY_MS[attempt]));
        if (asked !== person) return;
    }
}

export function refreshAccount(): Promise<void> {
    if (loading) return loading;
    const run = load().finally(() => {
        if (loading === run) loading = null;
    });
    loading = run;
    return run;
}

export function useAccount(isSignedIn = false): AccountState {
    useEffect(() => {
        if (isSignedIn && !loaded) void refreshAccount();
    }, [isSignedIn]);
    return useSyncExternalStore(
        subscribe,
        () => state,
        () => EMPTY
    );
}
