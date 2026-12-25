/** Cookies Clerk leaves in the browser, with or without its instance suffix. */
export const CLERK_COOKIE = /^(__session|__client_uat|__refresh|__clerk_active_context|clerk_active_context)(_[\w-]+)?$/;

/** Cheap hint that a Clerk session may exist. It proves nothing; the bridge checks for real. */
export function mayHaveClerkSession(cookies: Array<{ name: string; value: string }>): boolean {
    return cookies.some(({ name, value }) => /^__client_uat(_[\w-]+)?$/.test(name) && value !== "" && value !== "0");
}
