import { expect, test } from "@playwright/test";
import { ClipForgeClient, ClipForgeApiError } from "../src/lib/developer/client";
import {
  deterministicUuid,
  generateApiKey,
  generateWebhookSecret,
  hashApiKey,
  sha256Hex,
  signWebhookPayload,
  verifyWebhookSignature,
  webhookSignatureHeader,
} from "../src/lib/developer/crypto";
import {
  MAX_WEBHOOK_ATTEMPTS,
  parsePagination,
  rateWindowDecision,
  retryDelaySeconds,
  scopeAllows,
  validateWebhookUrlShape,
  ipIsGlobal,
} from "../src/lib/developer/policy";

test.describe("Phase 12 developer platform primitives", () => {
  test("API key generation is hashed-only and pepper-sensitive", () => {
    const a = generateApiKey();
    const b = generateApiKey();
    expect(a.secret).toMatch(/^cf_live_/);
    expect(a.hash).toMatch(/^[0-9a-f]{64}$/);
    expect(a.secret).not.toBe(b.secret);
    expect(hashApiKey(a.secret)).toBe(a.hash);
    expect(hashApiKey(a.secret, "pepper")).not.toBe(a.hash);
    expect(a.hash).not.toContain(a.secret.slice(8, 20));
  });

  test("webhook signing matches the cross-language scheme and rejects tampering", () => {
    const secret = generateWebhookSecret();
    const body = Buffer.from('{"id":"evt_1","type":"job.completed"}', "utf8");
    const header = webhookSignatureHeader(secret, body, 1_800_000_000);
    expect(header.startsWith("t=1800000000,v1=")).toBe(true);
    expect(verifyWebhookSignature(secret, body, header, { nowSeconds: 1_800_000_000 })).toBe(true);
    expect(verifyWebhookSignature(secret, Buffer.concat([body, Buffer.from("x")]), header, { nowSeconds: 1_800_000_000 })).toBe(false);
    expect(verifyWebhookSignature("whsec_other", body, header, { nowSeconds: 1_800_000_000 })).toBe(false);
    expect(signWebhookPayload(secret, body, 42)).toBe(signWebhookPayload(secret, body, 42));
  });

  test("webhook verification rejects stale timestamps (replay bound)", () => {
    const secret = "whsec_test";
    const body = "payload";
    const header = webhookSignatureHeader(secret, body, 1_800_000_000);
    expect(verifyWebhookSignature(secret, body, header, { nowSeconds: 1_800_000_000 + 300 })).toBe(true);
    expect(verifyWebhookSignature(secret, body, header, { nowSeconds: 1_800_000_000 + 301 })).toBe(false);
    expect(verifyWebhookSignature(secret, body, header, { nowSeconds: 1_800_000_000 - 301 })).toBe(false);
    expect(verifyWebhookSignature(secret, body, "", { nowSeconds: 1_800_000_000 })).toBe(false);
    expect(verifyWebhookSignature(secret, body, "v1=abc", { nowSeconds: 1_800_000_000 })).toBe(false);
  });

  test("deterministic UUIDs are stable per scope and distinct across scopes", () => {
    const one = deterministicUuid(`clipforge-dev-job:user:${sha256Hex("key-1")}`);
    const again = deterministicUuid(`clipforge-dev-job:user:${sha256Hex("key-1")}`);
    const other = deterministicUuid(`clipforge-dev-job:user:${sha256Hex("key-2")}`);
    expect(one).toBe(again);
    expect(one).not.toBe(other);
    expect(one).toMatch(/^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/);
  });

  test("retry schedule is bounded and increasing", () => {
    const delays = [1, 2, 3, 4, 5].map((a) => retryDelaySeconds(a));
    expect(delays.every((d) => d !== null && d > 0)).toBe(true);
    expect([...(delays as number[])].sort((x, y) => x - y)).toEqual(delays);
    expect(retryDelaySeconds(MAX_WEBHOOK_ATTEMPTS)).toBeNull();
    expect(retryDelaySeconds(0)).toBeNull();
  });

  test("webhook URL shape validation rejects SSRF-prone destinations", () => {
    expect(validateWebhookUrlShape("https://hooks.example.com/clipforge?x=1")).toBe(true);
    expect(validateWebhookUrlShape("http://hooks.example.com/hook")).toBe(false);
    expect(validateWebhookUrlShape("https://127.0.0.1/hook")).toBe(false);
    expect(validateWebhookUrlShape("https://169.254.169.254/latest/meta-data/")).toBe(false);
    expect(validateWebhookUrlShape("https://metadata.google.internal/hook")).toBe(false);
    expect(validateWebhookUrlShape("https://hooks.example.com:8443/hook")).toBe(false);
    expect(validateWebhookUrlShape("https://user:pass@hooks.example.com/hook")).toBe(false);
    expect(validateWebhookUrlShape("https://hooks.example.com/hook#frag")).toBe(false);
    expect(validateWebhookUrlShape("https://localhost/hook")).toBe(false);
  });

  test("delivery IP guard rejects private, loopback and metadata addresses", () => {
    expect(ipIsGlobal("8.8.8.8")).toBe(true);
    expect(ipIsGlobal("1.1.1.1")).toBe(true);
    expect(ipIsGlobal("127.0.0.1")).toBe(false);
    expect(ipIsGlobal("10.0.0.5")).toBe(false);
    expect(ipIsGlobal("172.16.0.1")).toBe(false);
    expect(ipIsGlobal("192.168.1.1")).toBe(false);
    expect(ipIsGlobal("169.254.169.254")).toBe(false);
    expect(ipIsGlobal("::1")).toBe(false);
    expect(ipIsGlobal("fe80::1")).toBe(false);
    expect(ipIsGlobal("fd00::1")).toBe(false);
    expect(ipIsGlobal("::ffff:127.0.0.1")).toBe(false);
    expect(ipIsGlobal("2606:4700:4700::1111")).toBe(true);
  });

  test("scopes: read keys cannot mutate, execute keys can", () => {
    expect(scopeAllows(["read"], "GET")).toBe(true);
    expect(scopeAllows(["read"], "POST")).toBe(false);
    expect(scopeAllows(["execute"], "POST")).toBe(true);
    expect(scopeAllows([], "GET")).toBe(false);
  });

  test("pagination clamps hostile input", () => {
    expect(parsePagination(new URLSearchParams("limit=9999&offset=-5"))).toEqual({ limit: 200, offset: 0 });
    expect(parsePagination(new URLSearchParams(""))).toEqual({ limit: 50, offset: 0 });
    expect(parsePagination(new URLSearchParams("limit=abc"))).toEqual({ limit: 50, offset: 0 });
  });

  test("rate window decision", () => {
    expect(rateWindowDecision(0, 120)).toEqual({ allowed: true, remaining: 119 });
    expect(rateWindowDecision(119, 120).allowed).toBe(true);
    expect(rateWindowDecision(120, 120).allowed).toBe(false);
    expect(rateWindowDecision(500, 120).remaining).toBe(0);
  });

  test("SDK client sends auth + idempotency headers and parses envelopes", async () => {
    const calls: Array<{ url: string; init: RequestInit }> = [];
    const fakeFetch = (async (url: any, init: any) => {
      calls.push({ url: String(url), init });
      return new Response(JSON.stringify({ data: { job: { id: "j1" } } }), { status: 202, headers: { "Content-Type": "application/json" } });
    }) as typeof fetch;
    const client = new ClipForgeClient({ baseUrl: "https://api.example.test/api/v1", apiKey: "cf_live_test123456789012", fetch: fakeFetch });
    const res = await client.submitJob({ projectId: "p1", mediaUrl: "https://example.com/v.mp4", idempotencyKey: "k-1" });
    expect(res.data.job.id).toBe("j1");
    const headers = calls[0].init.headers as Record<string, string>;
    expect(headers.Authorization).toBe("Bearer cf_live_test123456789012");
    expect(headers["Idempotency-Key"]).toBe("k-1");
    expect(ClipForgeClient.verifyWebhook("whsec_x", "body", webhookSignatureHeader("whsec_x", "body", Math.floor(Date.now() / 1000)))).toBe(true);
  });

  test("SDK client surfaces typed errors", async () => {
    const fakeFetch = (async () => new Response(
      JSON.stringify({ error: { code: "rate_limited", message: "slow down", correlation_id: "corr-1", retryable: true } }),
      { status: 429, headers: { "Content-Type": "application/json" } },
    )) as typeof fetch;
    const client = new ClipForgeClient({ baseUrl: "https://api.example.test/api/v1", apiKey: "cf_live_test123456789012", fetch: fakeFetch });
    const err = await client.getJob("j1").catch((e) => e);
    expect(err).toBeInstanceOf(ClipForgeApiError);
    expect((err as ClipForgeApiError).status).toBe(429);
    expect((err as ClipForgeApiError).code).toBe("rate_limited");
    expect((err as ClipForgeApiError).correlationId).toBe("corr-1");
    expect((err as ClipForgeApiError).retryable).toBe(true);
  });
});
