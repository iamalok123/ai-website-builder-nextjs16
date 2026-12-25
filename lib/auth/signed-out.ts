/** What a server action answers when nobody is signed in. The page then offers the login. */
export const SIGNED_OUT = { success: false, signedOut: true, error: "Please sign in to continue." } as const;
