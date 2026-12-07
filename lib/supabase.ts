import { createClient } from "@supabase/supabase-js";

const url = process.env.NEXT_PUBLIC_SUPABASE_URL;
// Prefer Supabase's current publishable-key variable name, while keeping
// compatibility with projects that still use the legacy anon-key name.
const key = process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY || process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY;

// A publishable/anon key may be used in a browser when Row Level Security is enabled.
// Never put a Supabase secret/service-role key in a NEXT_PUBLIC variable.
export const supabase = url && key ? createClient(url, key) : null;
