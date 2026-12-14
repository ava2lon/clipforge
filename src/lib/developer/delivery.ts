import "server-only";

/**
 * Asynchronous webhook delivery worker (Phase 12). Invoked by the cron tick
 * (`/api/cron/webhooks`), never inline with processing. At-least-once:
 * a lease (`claimed_at`) makes crashed deliveries eligible again.
 *
 * SSRF posture mirrors `renderer/ingestion.py`: shape validation at
 * registration AND delivery, DNS answers must all be globally routable,
 * connection pinned to a validated address, redirects never followed.
 */
import { lookup } from "node:dns/promises";
import { request as httpsRequest } from "node:https";
import { isIP } from "node:net";
import { createAdminClient } from "@/lib/supabase/admin";
import { getMembership, isMigrationPendingError } from "@/lib/workspaces/access";
import { decryptWebhookSecret, webhookSignatureHeader } from "./crypto";
import { buildEventEnvelope } from "./events";
import { ipIsGlobal, retryDelaySeconds, validateWebhookUrlShape } from "./policy";
export { ipIsGlobal };

type Admin = ReturnType<typeof createAdminClient>;

const LEASE_MS = 10 * 60 * 1000;
const DELIVERY_TIMEOUT_MS = 10_000;

function deliverPinned(url: URL, pinnedAddress: string, body: Buffer, headers: Record<string, string>): Promise<number> {
  return new Promise((resolve, reject) => {
    const req = httpsRequest(
      {
        hostname: url.hostname,
        path: `${url.pathname}${url.search}`,
        method: "POST",
        port: 443,
        headers: { ...headers, "Content-Length": String(body.length) },
        timeout: DELIVERY_TIMEOUT_MS,
        lookup: (_host: string, _options: unknown, callback: (...args: any[]) => void) => {
          const family = isIP(pinnedAddress);
          callback(null, pinnedAddress, family as 4 | 6);
        },
      } as any,
      (res) => {
        const status = res.statusCode ?? 0;
        let received = 0;
        res.on("data", (chunk: Buffer) => { received += chunk.length; if (received > 65_536) res.destroy(); });
        res.on("end", () => resolve(status));
        res.on("error", reject);
      },
    );
    req.on("timeout", () => req.destroy(new Error("Webhook delivery timed out.")));
    req.on("error", reject);
    req.end(body);
  });
}

export async function processDueDeliveries(limit = 20): Promise<{ processed: number; succeeded: number; failed: number; dead: number; skipped: number }> {
  const summary = { processed: 0, succeeded: 0, failed: 0, dead: 0, skipped: 0 };
  let admin: Admin;
  try { admin = createAdminClient(); } catch { return summary; }
  const nowIso = new Date().toISOString();
  const leaseCutoff = new Date(Date.now() - LEASE_MS).toISOString();
  const { data: due, error } = await admin
    .from("webhook_deliveries")
    .select("id, status, attempts")
    .or(`status.eq.pending,status.eq.failed`)
    .lte("next_attempt_at", nowIso)
    .order("next_attempt_at", { ascending: true })
    .limit(limit);
  let rows: any[] = due ?? [];
  if (error) {
    if (isMigrationPendingError(error)) return summary;
    console.error("Webhook delivery scan failed:", error.message);
    return summary;
  }
  // Stalled leases (worker crashed mid-delivery) become eligible again.
  const { data: stalled } = await admin
    .from("webhook_deliveries")
    .select("id, status, attempts")
    .eq("status", "delivering")
    .lt("claimed_at", leaseCutoff)
    .limit(limit);
  rows = [...rows, ...(stalled ?? [])].slice(0, limit);

  for (const row of rows) {
    summary.processed += 1;
    const { data: claimed } = await admin
      .from("webhook_deliveries")
      .update({ status: "delivering", claimed_at: new Date().toISOString(), updated_at: nowIso })
      .eq("id", row.id)
      .in("status", ["pending", "failed", "delivering"])
      .select("id")
      .maybeSingle();
    if (!claimed) { summary.skipped += 1; continue; }

    const finish = async (patch: Record<string, unknown>) => {
      await admin.from("webhook_deliveries").update({ ...patch, updated_at: new Date().toISOString() }).eq("id", row.id);
    };
    try {
      const { data: delivery } = await admin.from("webhook_deliveries").select("*").eq("id", row.id).maybeSingle();
      const { data: endpoint } = await admin.from("webhook_endpoints").select("*").eq("id", delivery?.endpoint_id).maybeSingle();
      if (!delivery || !endpoint || endpoint.disabled_at) {
        await finish({ status: "dead", last_error: "endpoint_unavailable" }); summary.dead += 1; continue;
      }
      if (endpoint.workspace_id) {
        const membership = await getMembership(admin, endpoint.workspace_id, String(endpoint.user_id));
        if (!membership) { await finish({ status: "dead", last_error: "owner_not_workspace_member" }); summary.dead += 1; continue; }
      }
      const { data: event } = await admin.from("developer_events").select("*").eq("id", delivery.event_id).maybeSingle();
      if (!event) { await finish({ status: "dead", last_error: "event_missing" }); summary.dead += 1; continue; }

      let secret: string;
      try { secret = decryptWebhookSecret(String(endpoint.secret_ciphertext)); }
      catch {
        // Not configured: do not burn attempts; retry in an hour.
        await finish({ status: "pending", next_attempt_at: new Date(Date.now() + 3_600_000).toISOString(), last_error: "delivery_not_configured" });
        summary.skipped += 1; continue;
      }

      const urlText = String(endpoint.url);
      if (!validateWebhookUrlShape(urlText)) {
        await finish({ status: "dead", last_error: "invalid_destination" }); summary.dead += 1; continue;
      }
      const url = new URL(urlText);
      const records = await lookup(url.hostname, { all: true, verbatim: true }).catch(() => []);
      const addresses = records.map((r) => r.address).filter(Boolean);
      if (!addresses.length || !addresses.every(ipIsGlobal)) {
        await finish({ status: "dead", last_error: "destination_not_public" }); summary.dead += 1; continue;
      }

      const body = Buffer.from(JSON.stringify(buildEventEnvelope(event)), "utf8");
      const timestamp = Math.floor(Date.now() / 1000);
      const headers = {
        "Content-Type": "application/json",
        "ClipForge-Signature": webhookSignatureHeader(secret, body, timestamp),
        "ClipForge-Event-Id": String(event.id),
        "ClipForge-Event-Type": String(event.type),
        "User-Agent": "ClipForge-Webhooks/2026-12-14",
      };
      const statusCode = await deliverPinned(url, addresses[0], body, headers);
      const attempts = Number(delivery.attempts ?? 0) + 1;
      if (statusCode >= 200 && statusCode < 300) {
        await finish({ status: "succeeded", attempts, claimed_at: null, last_status_code: statusCode, last_error: null });
        summary.succeeded += 1;
      } else {
        const delay = retryDelaySeconds(attempts);
        if (delay === null) {
          await finish({ status: "dead", attempts, claimed_at: null, last_status_code: statusCode, last_error: `http_${statusCode}` });
          summary.dead += 1;
        } else {
          const jitterSeconds = Math.floor(Math.random() * 30);
          await finish({ status: "pending", attempts, claimed_at: null, last_status_code: statusCode, last_error: `http_${statusCode}`, next_attempt_at: new Date(Date.now() + (delay + jitterSeconds) * 1000).toISOString() });
          summary.failed += 1;
        }
      }
    } catch (err) {
      const attempts = Number(row.attempts ?? 0) + 1;
      const delay = retryDelaySeconds(attempts);
      const message = (err instanceof Error ? err.message : "delivery_error").slice(0, 200);
      if (delay === null) { await finish({ status: "dead", attempts, claimed_at: null, last_error: message }); summary.dead += 1; }
      else {
        await finish({ status: "pending", attempts, claimed_at: null, last_error: message, next_attempt_at: new Date(Date.now() + delay * 1000).toISOString() });
        summary.failed += 1;
      }
    }
  }
  return summary;
}
