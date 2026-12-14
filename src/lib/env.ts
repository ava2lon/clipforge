/**
 * Phase 11 server environment validation (pure, node-testable).
 * Warn-only by design: a missing optional variable must never crash a
 * request path, but operators see the problem at startup and in /health.
 */

export const REQUIRED_SERVER_ENV = [
  "NEXT_PUBLIC_SUPABASE_URL",
  "NEXT_PUBLIC_SUPABASE_ANON_KEY",
  "SUPABASE_SERVICE_ROLE_KEY",
  "AVA2LON_STUDIO_API_KEY",
] as const;

export function findMissingServerEnv(env: Record<string, string | undefined>): string[] {
  return REQUIRED_SERVER_ENV.filter((name) => !env[name]?.trim());
}

export function isProductionEnv(env: Record<string, string | undefined>): boolean {
  return (env.CLIPFORGE_ENV ?? env.NODE_ENV ?? "").toLowerCase() === "production";
}
