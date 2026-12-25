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

export function refreshAccount(): Promise<void> {
    loading ??= getUserCreditInfo()
        .then((info) => {
            if (!info) return;
            loaded = true;
            publishAccount(info);
        })
        .catch(() => undefined)
        .finally(() => {
            loading = null;
        });
    return loading;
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
