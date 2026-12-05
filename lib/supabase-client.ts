import { createClient } from "@supabase/supabase-js";

let cachedSupabaseClient: ReturnType<typeof createClient> | null = null;

export function getSupabaseClient() {
    if (cachedSupabaseClient) return cachedSupabaseClient;
    const url = process.env.NEXT_PUBLIC_SUPABASE_URL;
    const key = process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY;
    if (!url || !key) return null;
    cachedSupabaseClient = createClient(url, key);
    return cachedSupabaseClient;
}
