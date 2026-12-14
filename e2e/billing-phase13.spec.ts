import { expect, test } from "@playwright/test";
import { createHmac, createHash } from "node:crypto";
import {
  addMonths,
  billingCapabilities,
  decimalToMinorUnits,
  formatMinorUnits,
  isEntitled,
  periodEnd,
  profilePlanFor,
  prorationCreditMinor,
  quotaSyncValue,
  usageThresholdReached,
  verifyFlutterwaveSignature,
  verifyPaystackSignature,
  BILLING_EVENTS,
} from "../src/lib/billing/policy";

test.describe("Phase 13 billing primitives", () => {
  test("money formatting is exact integer string math and rejects negatives/floats", () => {
    expect(formatMinorUnits(0, "NGN")).toBe("NGN 0.00");
    expect(formatMinorUnits(5, "NGN")).toBe("NGN 0.05");
    expect(formatMinorUnits(12345, "ngn")).toBe("NGN 123.45");
    expect(formatMinorUnits(500000, "NGN")).toBe("NGN 5000.00");
    expect(() => formatMinorUnits(-1, "NGN")).toThrow();
    expect(() => formatMinorUnits(1.5, "NGN")).toThrow();
  });

  test("decimal provider amounts convert to minor units exactly", () => {
    expect(decimalToMinorUnits("123.45")).toBe(12345);
    expect(decimalToMinorUnits("100")).toBe(10000);
    expect(decimalToMinorUnits("0.05")).toBe(5);
    expect(decimalToMinorUnits("1.005")).toBeNull();
    expect(decimalToMinorUnits(-3)).toBeNull();
    expect(decimalToMinorUnits("abc")).toBeNull();
  });

  test("calendar periods clamp days including leap years", () => {
    expect(addMonths(new Date("2024-01-31T10:00:00Z"), 1).toISOString()).toBe("2024-02-29T10:00:00.000Z");
    expect(addMonths(new Date("2023-01-31T10:00:00Z"), 1).toISOString()).toBe("2023-02-28T10:00:00.000Z");
    expect(periodEnd(new Date("2026-01-15T00:00:00Z"), "monthly").toISOString()).toBe("2026-02-15T00:00:00.000Z");
    expect(periodEnd(new Date("2024-02-29T00:00:00Z"), "annual").toISOString()).toBe("2025-02-28T00:00:00.000Z");
  });

  test("entitlement: canceled holds to period end, past_due holds through grace only", () => {
    const now = new Date("2026-02-01T00:00:00Z");
    expect(isEntitled({ status: "canceled", periodEndIso: "2026-02-15T00:00:00Z", graceDays: 0, now })).toBe(true);
    expect(isEntitled({ status: "canceled", periodEndIso: "2026-01-15T00:00:00Z", graceDays: 7, now })).toBe(false);
    expect(isEntitled({ status: "past_due", periodEndIso: "2026-01-30T00:00:00Z", graceDays: 3, now })).toBe(true);
    expect(isEntitled({ status: "past_due", periodEndIso: "2026-01-20T00:00:00Z", graceDays: 3, now })).toBe(false);
    expect(isEntitled({ status: "expired", periodEndIso: "2027-01-01T00:00:00Z", graceDays: 30, now })).toBe(false);
    expect(isEntitled({ status: "active", periodEndIso: null, graceDays: 0, now })).toBe(true);
  });

  test("proration uses integer floor arithmetic", () => {
    const start = new Date("2026-01-01T00:00:00Z");
    const end = new Date("2026-01-31T00:00:00Z");
    const mid = new Date("2026-01-16T00:00:00Z");
    const credit = prorationCreditMinor(300000, start, end, mid);
    expect(Number.isInteger(credit)).toBe(true);
    expect(credit).toBe(150000);
    expect(prorationCreditMinor(100, start, end, end)).toBe(0);
    expect(() => prorationCreditMinor(1.5, start, end, mid)).toThrow();
  });

  test("quota sync maps monthly allowances and unlimited sentinel", () => {
    expect(quotaSyncValue(1000, 600, 60)).toBe(1660);
    expect(quotaSyncValue(1000, null, 60)).toBe(0);
    expect(profilePlanFor("professional")).toBe("Pro");
    expect(profilePlanFor("enterprise")).toBe("Agency");
    expect(profilePlanFor("unknown")).toBe("Free");
  });

  test("usage threshold uses integer comparison and ignores unlimited", () => {
    expect(usageThresholdReached(480, 600)).toBe(true);
    expect(usageThresholdReached(479, 600)).toBe(false);
    expect(usageThresholdReached(999999, null)).toBe(false);
  });

  test("Paystack HMAC-SHA512 signature verifies and rejects tampering", async () => {
    const secret = "psk_test_secret";
    const body = '{"event":"charge.success","data":{"reference":"cf_1"}}';
    const expected = createHmac("sha512", secret).update(body, "utf8").digest("hex");
    expect(await verifyPaystackSignature(secret, body, expected)).toBe(true);
    expect(await verifyPaystackSignature(secret, body, expected.toUpperCase())).toBe(true);
    expect(await verifyPaystackSignature(secret, `${body}x`, expected)).toBe(false);
    expect(await verifyPaystackSignature("other", body, expected)).toBe(false);
    expect(await verifyPaystackSignature(secret, body, null)).toBe(false);
  });

  test("Flutterwave verif-hash is SHA-256 of the webhook secret", async () => {
    const secret = "flw_secret";
    const digest = createHash("sha256").update(secret, "utf8").digest("hex");
    expect(await verifyFlutterwaveSignature(secret, digest)).toBe(true);
    expect(await verifyFlutterwaveSignature(secret, "00".repeat(32))).toBe(false);
    expect(await verifyFlutterwaveSignature(secret, null)).toBe(false);
  });

  test("billing event catalogue matches the Phase 12 outbox and capabilities", () => {
    for (const event of BILLING_EVENTS) {
      expect((["subscription.created","subscription.updated","subscription.canceled","subscription.expired","payment.succeeded","payment.failed","invoice.created","usage.threshold_reached","entitlement.updated"] as string[])).toContain(event);
    }
    const caps = billingCapabilities();
    expect(caps.plans).toEqual(["free", "creator", "professional", "agency", "enterprise"]);
    expect(caps.providers).toEqual(["paystack", "flutterwave"]);
  });
});
