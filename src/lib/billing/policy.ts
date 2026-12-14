/**
 * Phase 13 billing policy (pure, browser-safe).
 * Mirrors backend `renderer/billing.py`; keep in sync.
 * Money is integer minor units only — formatting uses string math, never floats.
 */

export const BILLING_EVENTS = [
  "subscription.created",
  "subscription.updated",
  "subscription.canceled",
  "subscription.expired",
  "payment.succeeded",
  "payment.failed",
  "invoice.created",
  "usage.threshold_reached",
  "entitlement.updated",
] as const;
export type BillingEventType = (typeof BILLING_EVENTS)[number];

export const PLAN_KEYS = ["free", "creator", "professional", "agency", "enterprise"] as const;
export type PlanKey = (typeof PLAN_KEYS)[number];
export type BillingInterval = "monthly" | "annual";
export type BillingProviderName = "paystack" | "flutterwave";

/** Legacy profiles.plan enum mapping (enum has no Enterprise value). */
export const PROFILE_PLAN_MAP: Record<string, string> = {
  free: "Free",
  creator: "Creator",
  professional: "Pro",
  agency: "Agency",
  enterprise: "Agency",
};

export function profilePlanFor(planKey: string): string {
  return PROFILE_PLAN_MAP[planKey] ?? "Free";
}

/** Exact rendering of integer minor units, e.g. 12345 NGN -> "NGN 123.45". */
export function formatMinorUnits(amountMinor: number, currency: string): string {
  if (!Number.isInteger(amountMinor) || amountMinor < 0) {
    throw new Error("amountMinor must be a non-negative integer");
  }
  const digits = String(amountMinor).padStart(3, "0");
  const major = digits.slice(0, -2);
  const minor = digits.slice(-2);
  return `${(currency || "").toUpperCase()} ${major}.${minor}`;
}

/** Convert a provider decimal major amount (number|string) to minor units exactly. */
export function decimalToMinorUnits(value: unknown): number | null {
  if (typeof value === "number") {
    if (!Number.isFinite(value) || value < 0) return null;
    value = String(value);
  }
  if (typeof value !== "string") return null;
  const match = /^(\d+)(?:\.(\d{1,2}))?$/.exec(value.trim());
  if (!match) return null;
  const major = Number(match[1]);
  const minor = Number((match[2] ?? "").padEnd(2, "0") || "0");
  return major * 100 + minor;
}

/** Calendar month addition on UTC dates with day clamping (Jan 31 + 1mo -> Feb 28/29). */
export function addMonths(moment: Date, months: number): Date {
  const monthIndex = moment.getUTCFullYear() * 12 + moment.getUTCMonth() + months;
  const year = Math.floor(monthIndex / 12);
  const month = ((monthIndex % 12) + 12) % 12;
  const lastDay = new Date(Date.UTC(year, month + 1, 0)).getUTCDate();
  const day = Math.min(moment.getUTCDate(), lastDay);
  return new Date(Date.UTC(year, month, day, moment.getUTCHours(), moment.getUTCMinutes(), moment.getUTCSeconds(), moment.getUTCMilliseconds()));
}

export function periodEnd(start: Date, interval: BillingInterval): Date {
  return interval === "annual" ? addMonths(start, 12) : addMonths(start, 1);
}

export type EntitlementInput = {
  status: string;
  periodEndIso: string | null;
  graceDays: number;
  now?: Date;
};

/** Entitlement holds for active/trialing; canceled holds until period end; past_due through grace. */
export function isEntitled(input: EntitlementInput): boolean {
  const now = input.now ?? new Date();
  if (!["active", "trialing", "past_due", "canceled"].includes(input.status)) return false;
  if (!input.periodEndIso) return input.status === "active" || input.status === "trialing";
  const end = new Date(input.periodEndIso);
  if (Number.isNaN(end.getTime())) return false;
  if (now.getTime() < end.getTime()) return true;
  if (input.status === "past_due" && input.graceDays > 0) {
    return now.getTime() < end.getTime() + input.graceDays * 86_400_000;
  }
  return false;
}

/** Unused-portion proration credit in integer minor units (floor). */
export function prorationCreditMinor(priceMinor: number, periodStart: Date, periodEndDt: Date, changeAt: Date): number {
  if (!Number.isInteger(priceMinor) || priceMinor < 0) throw new Error("priceMinor must be a non-negative integer");
  const total = Math.floor((periodEndDt.getTime() - periodStart.getTime()) / 1000);
  const remaining = Math.floor((periodEndDt.getTime() - changeAt.getTime()) / 1000);
  if (total <= 0 || remaining <= 0) return 0;
  return Math.floor((priceMinor * Math.min(remaining, total)) / total);
}

/** quota = offset + monthly allowance + credit balance; unlimited (null) -> 0 sentinel. */
export function quotaSyncValue(offsetMinutes: number, monthlyMinutes: number | null, creditBalanceMinutes: number): number {
  if (monthlyMinutes === null) return 0;
  return Math.max(0, Math.trunc(offsetMinutes)) + Math.trunc(monthlyMinutes) + Math.max(0, Math.trunc(creditBalanceMinutes));
}

/** Integer threshold check: consumed/allowance >= pct% (no float division). */
export function usageThresholdReached(consumedMinutes: number, allowanceMinutes: number | null, pct = 80): boolean {
  if (allowanceMinutes === null || allowanceMinutes <= 0) return false;
  return consumedMinutes * 100 >= allowanceMinutes * pct;
}

export function entitlementNumber(entitlements: Record<string, unknown> | null | undefined, key: string): number | null {
  if (!entitlements || typeof entitlements !== "object") return null;
  const value = entitlements[key];
  if (value === null || value === undefined) return value === null ? null : null;
  return typeof value === "number" && Number.isFinite(value) ? Math.trunc(value) : null;
}

function hexEncode(bytes: Uint8Array): string {
  return Array.from(bytes).map((b) => b.toString(16).padStart(2, "0")).join("");
}

function hexEqualsConstantTime(a: string, b: string): boolean {
  const x = a.toLowerCase();
  const y = b.toLowerCase();
  if (x.length !== y.length) return false;
  let diff = 0;
  for (let i = 0; i < x.length; i += 1) diff |= x.charCodeAt(i) ^ y.charCodeAt(i);
  return diff === 0;
}

/** Paystack webhook signature: hex HMAC-SHA512(secret, rawBody). Async (WebCrypto). */
export async function verifyPaystackSignature(secret: string, rawBody: string | Uint8Array, headerValue: string | null): Promise<boolean> {
  if (!secret || !headerValue) return false;
  try {
    const key = await crypto.subtle.importKey("raw", new TextEncoder().encode(secret), { name: "HMAC", hash: "SHA-512" }, false, ["sign"]);
    const data = typeof rawBody === "string" ? new TextEncoder().encode(rawBody) : rawBody;
    const signature = await crypto.subtle.sign("HMAC", key, data as BufferSource);
    return hexEqualsConstantTime(hexEncode(new Uint8Array(signature)), headerValue.trim());
  } catch {
    return false;
  }
}

/** Flutterwave webhook signature: hex SHA-256(secret) compared to `verif-hash`. */
export async function verifyFlutterwaveSignature(secret: string, headerValue: string | null): Promise<boolean> {
  if (!secret || !headerValue) return false;
  try {
    const digest = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(secret));
    return hexEqualsConstantTime(hexEncode(new Uint8Array(digest)), headerValue.trim());
  } catch {
    return false;
  }
}

export function billingCapabilities() {
  return {
    plans: [...PLAN_KEYS],
    intervals: ["monthly", "annual"],
    providers: ["paystack", "flutterwave"],
    money: "integer minor units only; no floating-point financial arithmetic",
    events: [...BILLING_EVENTS],
    checkout_requires: "server-side provider verification; browser redirects never activate entitlements",
    prices_configured_by_admin: true,
  };
}
