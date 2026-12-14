/**
 * Phase 11: validate server environment at process startup (Node runtime).
 * Logs missing variables once; never throws into a request path.
 */
export async function register() {
  if (process.env.NEXT_RUNTIME !== "nodejs") return;
  const { findMissingServerEnv } = await import("@/lib/env");
  const missing = findMissingServerEnv(process.env);
  if (missing.length > 0) {
    console.warn(
      `[clipforge] Missing server environment variables: ${missing.join(", ")}. ` +
        "Affected features will fail closed until they are configured.",
    );
  }
}
