import { expect, test } from "@playwright/test";
import { findMissingServerEnv, isProductionEnv, REQUIRED_SERVER_ENV } from "../src/lib/env";

test("server env validation lists every missing required variable", () => {
  expect(findMissingServerEnv({})).toEqual([...REQUIRED_SERVER_ENV]);
  expect(findMissingServerEnv({
    NEXT_PUBLIC_SUPABASE_URL: "https://example.supabase.co",
    NEXT_PUBLIC_SUPABASE_ANON_KEY: "anon",
    SUPABASE_SERVICE_ROLE_KEY: "service",
    AVA2LON_STUDIO_API_KEY: "key",
  })).toEqual([]);
  // Blank/whitespace values count as missing.
  expect(findMissingServerEnv({
    NEXT_PUBLIC_SUPABASE_URL: "  ",
    NEXT_PUBLIC_SUPABASE_ANON_KEY: "anon",
    SUPABASE_SERVICE_ROLE_KEY: "service",
    AVA2LON_STUDIO_API_KEY: "key",
  })).toEqual(["NEXT_PUBLIC_SUPABASE_URL"]);
});

test("production detection honours CLIPFORGE_ENV then NODE_ENV", () => {
  expect(isProductionEnv({ CLIPFORGE_ENV: "Production" })).toBe(true);
  expect(isProductionEnv({ NODE_ENV: "production" })).toBe(true);
  expect(isProductionEnv({ CLIPFORGE_ENV: "staging", NODE_ENV: "production" })).toBe(false);
  expect(isProductionEnv({})).toBe(false);
});
