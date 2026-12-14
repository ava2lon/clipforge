import "server-only";
import { createHash } from "node:crypto";
import { canonicalStringify } from "./policy";

/** SHA-256 of the canonical payload encoding (server-only; mirrors backend). */
export function payloadSha256(payload: unknown): string {
  return createHash("sha256").update(canonicalStringify(payload), "utf8").digest("hex");
}
