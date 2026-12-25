"use client";

import { createAuthClient } from "better-auth/react";

/** Talks to /api/auth on this site. A request that never answers must not lock the form for good. */
export const authClient = createAuthClient({ fetchOptions: { timeout: 45_000 } });
