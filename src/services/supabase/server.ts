import { createServerClient } from "@supabase/ssr";
import { cookies } from "next/headers";

/**
 * Generates an isolated, authenticated Supabase Client factory 
 * optimized for Next.js 15 App Router Server environments.
 */
export async function getSupabaseServerClient() {
  const cookieStore = await cookies();
  const supabaseUrl = process.env.NEXT_PUBLIC_SUPABASE_URL;
  const supabaseAnonKey = process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY;

  // Runtime Assertions: Enforce configuration safety before initializing client contexts
  if (!supabaseUrl || !supabaseAnonKey) {
    throw new Error(
      "[Supabase Server Client Error]: Target environments are missing. Ingest NEXT_PUBLIC_SUPABASE_URL and NEXT_PUBLIC_SUPABASE_ANON_KEY into system parameters."
    );
  }

  return createServerClient(
    supabaseUrl,
    supabaseAnonKey,
    {
      cookies: {
        /**
         * Resolves the entire active raw cookie matrix down from incoming server headers
         */
        getAll() {
          return cookieStore.getAll();
        },
        /**
         * Consolidates token updating and deletion actions into a single asynchronous sequence.
         * Explicitly required by Next.js 15 to handle mutations within Route Handlers and Server Actions.
         */
        async setAll(cookiesToSet) {
          try {
            // Process cookie operations sequentially to avoid thread-racing locks inside the server engine
            for (const { name, value, options } of cookiesToSet) {
              await cookieStore.set(name, value, options);
            }
          } catch {
            // Next.js explicitly prevents cookie write operations if invoked from a read-only 
            // Server Component layout frame. This catch block safely suppresses those expected boundaries.
          }
        },
      },
    }
  );
}
