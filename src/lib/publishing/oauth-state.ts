import "server-only";
import { createHmac, randomUUID, timingSafeEqual } from "node:crypto";

/**
 * Signed OAuth `state` for publishing providers (Phase 5).
 * Format: base64url(payload).base64url(hmac) where payload binds the
 * Supabase user id + provider + expiry. Verified on callback before any
 * code exchange — fixes the legacy callback's missing state validation
 * for publishing providers (google/github sign-in flow is untouched).
 */

const STATE_TTL_SECONDS = 600;

function secret(): string {
  const value = process.env.PUBLISHING_OAUTH_STATE_SECRET || process.env.SUPABASE_SERVICE_ROLE_KEY || "";
  if (!value) throw new Error("OAuth state secret is not configured on the server.");
  return value;
}

function sign(payloadB64: string): string {
  return createHmac("sha256", secret()).update(payloadB64).digest("base64url");
}

export interface PublishingOAuthState {
  userId: string;
  provider: string;
  expiresAt: number;
  nonce: string;
}

export function createPublishingOAuthState(userId: string, provider: string): string {
  const payload: PublishingOAuthState = {
    userId,
    provider,
    expiresAt: Math.floor(Date.now() / 1000) + STATE_TTL_SECONDS,
    nonce: randomUUID(),
  };
  const payloadB64 = Buffer.from(JSON.stringify(payload), "utf8").toString("base64url");
  return `${payloadB64}.${sign(payloadB64)}`;
}

export function verifyPublishingOAuthState(
  state: string,
  expected: { userId: string; provider: string },
): boolean {
  try {
    const [payloadB64, signature, extra] = state.split(".");
    if (!payloadB64 || !signature || extra) return false;
    const expectedSig = Buffer.from(sign(payloadB64));
    const supplied = Buffer.from(signature);
    if (expectedSig.length !== supplied.length || !timingSafeEqual(expectedSig, supplied)) return false;
    const payload = JSON.parse(Buffer.from(payloadB64, "base64url").toString("utf8")) as PublishingOAuthState;
    if (payload.userId !== expected.userId || payload.provider !== expected.provider) return false;
    if (!payload.expiresAt || payload.expiresAt < Math.floor(Date.now() / 1000)) return false;
    return true;
  } catch {
    return false;
  }
}
