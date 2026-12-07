import { createClient } from "@supabase/supabase-js";

const url = process.env.NEXT_PUBLIC_SUPABASE_URL;
const key = process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY;

// This is the publishable/anon key, safe to expose when Row Level Security is enabled.
// Never put a Supabase service-role/secret key in a NEXT_PUBLIC variable.
export const supabase = url && key ? createClient(url, key) : null;
