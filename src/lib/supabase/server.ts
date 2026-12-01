import { createServerClient } from "@supabase/ssr";
import { cookies } from "next/headers";
import { createStorageTimeoutFetch } from "@/lib/supabase/storage-timeout-fetch";

/**
 * Instantiates a type-safe, authenticated Supabase Client context
 * explicitly engineered for Next.js 15 App Router Server environments.
 */
export async function createClient() {
  const cookieStore = await cookies();

  const supabaseUrl = process.env.NEXT_PUBLIC_SUPABASE_URL;
  const supabaseAnonKey = process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY;

  // Runtime Assertions: Fail fast during initialization if the environment configuration is unhydrated
  if (!supabaseUrl || !supabaseAnonKey) {
    throw new Error(
      "[Supabase Server Client Error]: Missing infrastructure target coordinates. Ensure NEXT_PUBLIC_SUPABASE_URL and NEXT_PUBLIC_SUPABASE_ANON_KEY are injected into current container cells."
    );
  }

  return createServerClient(
    supabaseUrl,
    supabaseAnonKey,
    {
      global: {
        fetch: createStorageTimeoutFetch(),
      },
      cookies: {
        /**
         * Resolves the complete incoming raw cookie store payload arrays
         */
        getAll() {
          return cookieStore.getAll();
        },
        /**
         * Safe asynchronous synchronization block allowing downstream Server Actions 
         * and Route Handlers to commit refreshed access tokens cleanly back to client headers.
         */
        async setAll(cookiesToSet) {
          try {
            // Sequential async processing loop to prevent racing state locks inside Next.js core server sub-engines
            for (const { name, value, options } of cookiesToSet) {
              await cookieStore.set(name, value, options);
            }
          } catch {
            // Next.js explicitly blocks cookie write actions if called from an isolated, 
            // read-only Server Component layout frame. This catch block safely suppresses those expected boundaries.
          }
        },
      },
    }
  );
}
