/**
 * Phase 12 developer credentials and webhook signing (pure, Node).
 *
 * Must agree byte-for-byte with backend `renderer/developer_platform.py`:
 * header `ClipForge-Signature: t=<unix>,v1=<hex>` over `"{t}.{rawBody}"`.
 * API keys are stored as SHA-256 hashes only (optional server pepper).
 * Webhook secrets are stored AES-256-GCM encrypted; the plaintext secret is
 * shown once at creation/rotation and never persisted in browser state.
 */
import {
  createCipheriv,
  createDecipheriv,
  createHash,
  createHmac,
  randomBytes,
  timingSafeEqual,
} from "node:crypto";

export const WEBHOOK_SIGNATURE_HEADER = "ClipForge-Signature";
export const WEBHOOK_TOLERANCE_SECONDS = 300;

export function generateApiKey(): { secret: string; prefix: string; hash: string } {
  const randomPart = randomBytes(32).toString("base64url");
  const secret = `cf_live_${randomPart}`;
  return { secret, prefix: secret.slice(0, 16), hash: hashApiKey(secret) };
}

export function hashApiKey(secret: string, pepper = process.env.CLIPFORGE_API_KEY_PEPPER ?? ""): string {
  const material = pepper ? `${pepper}\0${secret}` : secret;
  return createHash("sha256").update(material).digest("hex");
}

export function generateWebhookSecret(): string {
  return `whsec_${randomBytes(32).toString("base64url")}`;
}

function encryptionKey(): Buffer {
  const raw = process.env.CLIPFORGE_WEBHOOK_ENCRYPTION_KEY ?? "";
  if (!raw) throw new Error("CLIPFORGE_WEBHOOK_ENCRYPTION_KEY is not configured.");
  let key: Buffer;
  try {
    key = /^[0-9a-fA-F]{64}$/.test(raw.trim())
      ? Buffer.from(raw.trim(), "hex")
      : Buffer.from(raw.trim(), "base64");
  } catch {
    throw new Error("CLIPFORGE_WEBHOOK_ENCRYPTION_KEY must be 32-byte hex or base64.");
  }
  if (key.length !== 32) {
    throw new Error("CLIPFORGE_WEBHOOK_ENCRYPTION_KEY must decode to exactly 32 bytes.");
  }
  return key;
}

export function encryptWebhookSecret(secret: string): string {
  const iv = randomBytes(12);
  const cipher = createCipheriv("aes-256-gcm", encryptionKey(), iv);
  const ciphertext = Buffer.concat([cipher.update(secret, "utf8"), cipher.final()]);
  const tag = cipher.getAuthTag();
  return ["v1", iv.toString("base64url"), tag.toString("base64url"), ciphertext.toString("base64url")].join(":");
}

export function decryptWebhookSecret(stored: string): string {
  const parts = stored.split(":");
  if (parts.length !== 4 || parts[0] !== "v1") throw new Error("Stored webhook secret is malformed.");
  const [, ivB64, tagB64, dataB64] = parts;
  const decipher = createDecipheriv("aes-256-gcm", encryptionKey(), Buffer.from(ivB64, "base64url"));
  decipher.setAuthTag(Buffer.from(tagB64, "base64url"));
  return Buffer.concat([
    decipher.update(Buffer.from(dataB64, "base64url")),
    decipher.final(),
  ]).toString("utf8");
}

export function signWebhookPayload(secret: string, rawBody: Buffer | string, timestampSeconds: number): string {
  const body = Buffer.isBuffer(rawBody) ? rawBody : Buffer.from(rawBody, "utf8");
  const message = Buffer.concat([Buffer.from(`${timestampSeconds}.`, "utf8"), body]);
  return createHmac("sha256", secret).update(message).digest("hex");
}

export function webhookSignatureHeader(
  secret: string,
  rawBody: Buffer | string,
  timestampSeconds = Math.floor(Date.now() / 1000),
): string {
  return `t=${timestampSeconds},v1=${signWebhookPayload(secret, rawBody, timestampSeconds)}`;
}

export function verifyWebhookSignature(
  secret: string,
  rawBody: Buffer | string,
  headerValue: string | null | undefined,
  opts: { toleranceSeconds?: number; nowSeconds?: number } = {},
): boolean {
  if (!secret || !headerValue) return false;
  const fields = new Map<string, string>();
  for (const part of headerValue.split(",")) {
    const eq = part.indexOf("=");
    if (eq > 0) fields.set(part.slice(0, eq).trim(), part.slice(eq + 1).trim());
  }
  const tRaw = fields.get("t");
  const provided = fields.get("v1")?.toLowerCase();
  if (!tRaw || !provided || !/^\d+$/.test(tRaw)) return false;
  const timestamp = Number(tRaw);
  const now = opts.nowSeconds ?? Math.floor(Date.now() / 1000);
  const tolerance = opts.toleranceSeconds ?? WEBHOOK_TOLERANCE_SECONDS;
  if (Math.abs(now - timestamp) > tolerance) return false;
  const expected = signWebhookPayload(secret, rawBody, timestamp);
  if (expected.length !== provided.length) return false;
  try {
    return timingSafeEqual(Buffer.from(expected, "utf8"), Buffer.from(provided, "utf8"));
  } catch {
    return false;
  }
}

/** Previous-secret acceptance during the 24h rotation window (hash compare). */
export function hashWebhookSecret(secret: string): string {
  return createHash("sha256").update(secret).digest("hex");
}

/** Deterministic UUID (v4-shaped) from an idempotency scope; replay-safe. */
export function deterministicUuid(scope: string): string {
  const hex = createHash("sha256").update(scope).digest("hex");
  const bytes = Buffer.from(hex.slice(0, 32), "hex");
  bytes[6] = (bytes[6] & 0x0f) | 0x40;
  bytes[8] = (bytes[8] & 0x3f) | 0x80;
  const h = bytes.toString("hex");
  return `${h.slice(0, 8)}-${h.slice(8, 12)}-${h.slice(12, 16)}-${h.slice(16, 20)}-${h.slice(20, 32)}`;
}

export function sha256Hex(value: string): string {
  return createHash("sha256").update(value).digest("hex");
}
