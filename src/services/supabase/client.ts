"use client";

import { createBrowserClient } from "@supabase/ssr";
import { type SupabaseClient } from "@supabase/supabase-js"; // FIX: Routed type declaration from core JS library

// Private block caching the singleton instance across browser context frames
let supabaseBrowserInstance: SupabaseClient | null = null;

/**
 * Generates and caches a singleton Supabase Client context instance for client-side processing.
 * Prevents execution leaks and multi-instantiation cycles during fast UI re-renders.
 */
export function getSupabaseBrowserClient(): SupabaseClient {
  if (supabaseBrowserInstance) {
    return supabaseBrowserInstance;
  }

  const supabaseUrl = process.env.NEXT_PUBLIC_SUPABASE_URL;
  const supabaseAnonKey = process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY;

  if (!supabaseUrl || !supabaseAnonKey) {
    throw new Error(
      "[Supabase Driver Fault]: Crucial pipeline environment config variables (NEXT_PUBLIC_SUPABASE_URL / NEXT_PUBLIC_SUPABASE_ANON_KEY) are missing."
    );
  }

  // Instantiate client boundary using mapped environment vectors
  supabaseBrowserInstance = createBrowserClient(supabaseUrl, supabaseAnonKey);

  return supabaseBrowserInstance;
}

// Alternative alias matching generic import patterns downstream if needed
export const supabaseClient = (): SupabaseClient => getSupabaseBrowserClient();
