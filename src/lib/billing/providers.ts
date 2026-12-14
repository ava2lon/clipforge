import "server-only";

/**
 * Phase 13 payment-provider adapters (server-only).
 * One provider is selected by BILLING_PROVIDER (paystack | flutterwave).
 * Default: disabled — paid checkout fails closed with 503 until an operator
 * configures server-side credentials. No key ever reaches the browser.
 */
import { createHash } from "node:crypto";
import {
  decimalToMinorUnits,
  formatMinorUnits,
  verifyFlutterwaveSignature,
  verifyPaystackSignature,
  type BillingProviderName,
} from "./policy";
export type { BillingProviderName } from "./policy";

export class BillingProviderError extends Error {
  readonly status: number;
  constructor(message: string, status = 502) { super(message); this.status = status; }
}

export type CheckoutInit = {
  email: string;
  amountMinor: number;
  currency: string;
  reference: string;
  callbackUrl: string;
  metadata: Record<string, unknown>;
};

export type VerifiedTransaction = {
  provider: BillingProviderName;
  reference: string;
  status: "succeeded" | "failed" | "pending";
  amountMinor: number | null;
  currency: string | null;
  providerTransactionId: string | null;
  customerEmail: string | null;
};

export type NormalizedWebhook = {
  provider: BillingProviderName;
  providerEventId: string;
  eventType: string;
  reference: string | null;
};

export interface BillingProviderAdapter {
  name: BillingProviderName;
  initialize(input: CheckoutInit): Promise<{ authorizationUrl: string }>;
  verifyTransaction(reference: string): Promise<VerifiedTransaction>;
  verifyWebhook(rawBody: string, headers: Headers): Promise<boolean>;
  parseWebhook(payload: unknown, rawBody: string): NormalizedWebhook | null;
  refund(input: { reference: string; amountMinor: number; currency: string; reason?: string }): Promise<{ providerRefundId: string }>;
}

type FetchFn = typeof fetch;

function timeoutSignal(): AbortSignal {
  return AbortSignal.timeout(15_000);
}

async function jsonRequest(fetchFn: FetchFn, url: string, init: RequestInit): Promise<any> {
  let response: Response;
  try {
    response = await fetchFn(url, { ...init, signal: timeoutSignal() });
  } catch {
    throw new BillingProviderError("Payment provider is unreachable.");
  }
  const body: any = await response.json().catch(() => null);
  if (!response.ok) {
    throw new BillingProviderError(`Payment provider rejected the request (HTTP ${response.status}).`);
  }
  return body;
}

function bodyHash(rawBody: string): string {
  return createHash("sha256").update(rawBody, "utf8").digest("hex");
}

class PaystackAdapter implements BillingProviderAdapter {
  readonly name = "paystack" as const;
  constructor(private readonly secret: string, private readonly fetchFn: FetchFn) {}
  private headers() {
    return { Authorization: `Bearer ${this.secret}`, "Content-Type": "application/json" };
  }
  async initialize(input: CheckoutInit) {
    const body = await jsonRequest(this.fetchFn, "https://api.paystack.co/transaction/initialize", {
      method: "POST", headers: this.headers(),
      body: JSON.stringify({
        email: input.email, amount: input.amountMinor, currency: input.currency.toUpperCase(),
        reference: input.reference, callback_url: input.callbackUrl, metadata: input.metadata,
      }),
    });
    const url = body?.data?.authorization_url;
    if (body?.status !== true || typeof url !== "string" || !url.startsWith("https://")) {
      throw new BillingProviderError("Paystack did not return a checkout URL.");
    }
    return { authorizationUrl: url };
  }
  async verifyTransaction(reference: string): Promise<VerifiedTransaction> {
    const body = await jsonRequest(this.fetchFn, `https://api.paystack.co/transaction/verify/${encodeURIComponent(reference)}`, {
      method: "GET", headers: this.headers(),
    });
    const data = body?.data ?? {};
    return {
      provider: "paystack",
      reference: String(data.reference ?? reference),
      status: data.status === "success" ? "succeeded" : data.status === "failed" || data.status === "abandoned" ? "failed" : "pending",
      amountMinor: Number.isInteger(data.amount) ? data.amount : null,
      currency: typeof data.currency === "string" ? data.currency.toUpperCase() : null,
      providerTransactionId: data.id != null ? String(data.id) : null,
      customerEmail: typeof data.customer?.email === "string" ? data.customer.email : null,
    };
  }
  async verifyWebhook(rawBody: string, headers: Headers) {
    return verifyPaystackSignature(this.secret, rawBody, headers.get("x-paystack-signature"));
  }
  parseWebhook(payload: unknown, rawBody: string): NormalizedWebhook | null {
    const event = (payload as any)?.event;
    const reference = (payload as any)?.data?.reference;
    if (typeof event !== "string") return null;
    return {
      provider: "paystack",
      providerEventId: `paystack:${event}:${typeof reference === "string" ? reference : bodyHash(rawBody)}`,
      eventType: event,
      reference: typeof reference === "string" ? reference : null,
    };
  }
  async refund(input: { reference: string; amountMinor: number }) {
    const body = await jsonRequest(this.fetchFn, "https://api.paystack.co/refund", {
      method: "POST", headers: this.headers(),
      body: JSON.stringify({ transaction: input.reference, amount: input.amountMinor }),
    });
    const id = body?.data?.id ?? body?.data?.reference;
    if (body?.status !== true || id == null) throw new BillingProviderError("Paystack did not confirm the refund.");
    return { providerRefundId: String(id) };
  }
}

class FlutterwaveAdapter implements BillingProviderAdapter {
  readonly name = "flutterwave" as const;
  constructor(private readonly secret: string, private readonly fetchFn: FetchFn) {}
  private headers() {
    return { Authorization: `Bearer ${this.secret}`, "Content-Type": "application/json" };
  }
  async initialize(input: CheckoutInit) {
    const [major] = formatMinorUnits(input.amountMinor, input.currency).split(" ");
    const body = await jsonRequest(this.fetchFn, "https://api.flutterwave.com/v3/payments", {
      method: "POST", headers: this.headers(),
      body: JSON.stringify({
        tx_ref: input.reference, amount: major, currency: input.currency.toUpperCase(),
        redirect_url: input.callbackUrl, customer: { email: input.email },
        meta: input.metadata, payment_options: "card",
      }),
    });
    const url = body?.data?.link;
    if (body?.status !== "success" || typeof url !== "string" || !url.startsWith("https://")) {
      throw new BillingProviderError("Flutterwave did not return a checkout URL.");
    }
    return { authorizationUrl: url };
  }
  async verifyTransaction(reference: string): Promise<VerifiedTransaction> {
    const body = await jsonRequest(this.fetchFn, `https://api.flutterwave.com/v3/transactions/verify_by_reference?tx_ref=${encodeURIComponent(reference)}`, {
      method: "GET", headers: this.headers(),
    });
    const data = body?.data ?? {};
    const statusRaw = String(data.status ?? "");
    return {
      provider: "flutterwave",
      reference: String(data.tx_ref ?? reference),
      status: statusRaw === "successful" ? "succeeded" : statusRaw === "failed" ? "failed" : "pending",
      amountMinor: decimalToMinorUnits(data.amount),
      currency: typeof data.currency === "string" ? data.currency.toUpperCase() : null,
      providerTransactionId: data.id != null ? String(data.id) : null,
      customerEmail: typeof data.customer?.email === "string" ? data.customer.email : null,
    };
  }
  async verifyWebhook(_rawBody: string, headers: Headers) {
    return verifyFlutterwaveSignature(this.secret, headers.get("verif-hash"));
  }
  parseWebhook(payload: unknown, rawBody: string): NormalizedWebhook | null {
    const event = (payload as any)?.event;
    const data = (payload as any)?.data ?? {};
    if (typeof event !== "string") return null;
    const reference = typeof data.tx_ref === "string" ? data.tx_ref : null;
    const idPart = data.id != null ? String(data.id) : reference ?? bodyHash(rawBody);
    return { provider: "flutterwave", providerEventId: `flutterwave:${event}:${idPart}`, eventType: event, reference };
  }
  async refund(_input: { reference: string; amountMinor: number }): Promise<{ providerRefundId: string }> {
    // Flutterwave refunds are addressed by numeric transaction id, which we
    // do not persist as a public reference; fail loudly instead of guessing.
    throw new BillingProviderError("Flutterwave refunds are not supported by this adapter; process the refund in the provider dashboard and record it as a manual refund.", 501);
  }
}

export function configuredProviderName(): BillingProviderName | null {
  const value = (process.env.BILLING_PROVIDER ?? "").trim().toLowerCase();
  return value === "paystack" || value === "flutterwave" ? value : null;
}

export function getBillingProvider(fetchFn: FetchFn = fetch): BillingProviderAdapter | null {
  const name = configuredProviderName();
  if (name === "paystack") {
    const secret = process.env.PAYSTACK_SECRET_KEY?.trim();
    return secret ? new PaystackAdapter(secret, fetchFn) : null;
  }
  if (name === "flutterwave") {
    const secret = process.env.FLUTTERWAVE_SECRET_KEY?.trim();
    return secret ? new FlutterwaveAdapter(secret, fetchFn) : null;
  }
  return null;
}

export function getBillingProviderByName(name: string, fetchFn: FetchFn = fetch): BillingProviderAdapter | null {
  if (name === "paystack") {
    const secret = process.env.PAYSTACK_SECRET_KEY?.trim();
    return secret ? new PaystackAdapter(secret, fetchFn) : null;
  }
  if (name === "flutterwave") {
    const secret = process.env.FLUTTERWAVE_SECRET_KEY?.trim();
    return secret ? new FlutterwaveAdapter(secret, fetchFn) : null;
  }
  return null;
}

export function billingAdminEmails(): string[] {
  return (process.env.BILLING_ADMIN_EMAILS ?? "").split(",").map((e) => e.trim().toLowerCase()).filter(Boolean);
}

export function isBillingAdminEmail(email: string | null | undefined): boolean {
  if (!email) return false;
  return billingAdminEmails().includes(email.trim().toLowerCase());
}
