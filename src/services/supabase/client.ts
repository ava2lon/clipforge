"use client";

import { createBrowserClient, type SupabaseClient } from "@supabase/ssr";

// Private variable to hold the singleton instance across client re-renders
let supabaseBrowserInstance: SupabaseClient | null = null;

/**
 * Returns a cached singleton instance of the Supabase Client for client-side operations.
 * Safely prevents duplicate connection initializations during component re-renders.
 */
export function getSupabaseBrowserClient(): SupabaseClient {
  // If the instance already exists, return it immediately instead of instantiating a new one
  if (supabaseBrowserInstance) {
    return supabaseBrowserInstance;
  }

  const supabaseUrl = process.env.NEXT_PUBLIC_SUPABASE_URL;
  const supabaseAnonKey = process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY;

  // Runtime Assertions: Fail fast if environment configurations are missing from the client build
  if (!supabaseUrl || !supabaseAnonKey) {
    throw new Error(
      "[Supabase Browser Client Error]: Missing target credentials. Ensure NEXT_PUBLIC_SUPABASE_URL and NEXT_PUBLIC_SUPABASE_ANON_KEY are injected into your environment variables mapping."
    );
  }

  // Initialize the singleton instance exactly once
  supabaseBrowserInstance = createBrowserClient(supabaseUrl, supabaseAnonKey, {
    auth: {
      persistSession: true, // Guarantees auth tokens are cached in localStorage/cookies automatically
      autoRefreshToken: true, // Allows the client to handle background token refreshes seamlessly
      detectSessionInUrl: true, // Vital for catching incoming hash tokens during OAuth callback redirects
    },
  });

  return supabaseBrowserInstance;
}
