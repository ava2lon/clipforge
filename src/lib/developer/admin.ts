import "server-only";

/**
 * Developer key + webhook endpoint administration (Phase 12).
 * Used by session-authenticated dashboard routes. API keys can never call
 * these functions — key management requires a Supabase session (see
 * /api/studio/developer/**). Secrets are returned exactly once.
 */
import { randomUUID } from "node:crypto";
import { createAdminClient } from "@/lib/supabase/admin";
import { getMembership } from "@/lib/workspaces/access";
import {
  decryptWebhookSecret, encryptWebhookSecret, generateApiKey, generateWebhookSecret, hashWebhookSecret,
} from "./crypto";
import { emitDeveloperEvent } from "./events";
import { API_SCOPES, EVENT_TYPES, validateWebhookUrlShape, type ApiScope } from "./policy";
import { assertWebhookCap, BillingError } from "@/lib/billing/service";

type Admin = ReturnType<typeof createAdminClient>;

export class DeveloperAdminError extends Error {
  readonly status: number;
  constructor(message: string, status = 400) { super(message); this.status = status; }
}

function normaliseEvents(value: unknown): string[] {
  if (value === undefined || value === null) return [];
  if (!Array.isArray(value)) throw new DeveloperAdminError("events must be an array of event types.");
  const allowed = new Set<string>([...EVENT_TYPES, "*"]);
  const events = [...new Set(value.map((v) => String(v)))];
  if (events.some((e) => !allowed.has(e))) throw new DeveloperAdminError(`Unknown event type. Allowed: ${[...EVENT_TYPES].join(", ")}, or * for all.`);
  return events;
}

async function assertWorkspaceAccess(admin: Admin, workspaceId: string | null, userId: string): Promise<void> {
  if (!workspaceId) return;
  const membership = await getMembership(admin, workspaceId, userId);
  if (!membership) throw new DeveloperAdminError("You are not a member of this workspace.", 403);
}

export async function createDeveloperKey(admin: Admin, input: {
  userId: string; workspaceId?: string | null; name: string; scopes?: string[]; expiresAt?: string | null;
}): Promise<{ key: Record<string, any>; secret: string }> {
  const name = input.name?.trim();
  if (!name || name.length > 80) throw new DeveloperAdminError("name is required (max 80 characters).");
  const scopes = (input.scopes?.length ? input.scopes : ["read"]).filter((s): s is ApiScope => (API_SCOPES as readonly string[]).includes(s));
  if (!scopes.length) throw new DeveloperAdminError("scopes must include read and/or execute.");
  await assertWorkspaceAccess(admin, input.workspaceId ?? null, input.userId);
  const generated = generateApiKey();
  const { data, error } = await admin.from("developer_api_keys").insert({
    user_id: input.userId,
    workspace_id: input.workspaceId ?? null,
    name,
    key_prefix: generated.prefix,
    key_hash: generated.hash,
    scopes: [...new Set(scopes)],
    expires_at: input.expiresAt ?? null,
  }).select("id, name, key_prefix, scopes, workspace_id, expires_at, revoked_at, last_used_at, created_at").single();
  if (error || !data) throw new DeveloperAdminError("Could not create API key.", 500);
  return { key: data as Record<string, any>, secret: generated.secret };
}

export async function revokeDeveloperKey(admin: Admin, keyId: string, userId: string): Promise<void> {
  const { data, error } = await admin.from("developer_api_keys")
    .update({ revoked_at: new Date().toISOString(), updated_at: new Date().toISOString() })
    .eq("id", keyId).eq("user_id", userId).is("revoked_at", null)
    .select("id").maybeSingle();
  if (error) throw new DeveloperAdminError("Could not revoke API key.", 500);
  if (!data) throw new DeveloperAdminError("API key not found or already revoked.", 404);
}

export async function rotateDeveloperKey(admin: Admin, keyId: string, userId: string): Promise<{ key: Record<string, any>; secret: string }> {
  const { data: existing, error } = await admin.from("developer_api_keys").select("*")
    .eq("id", keyId).eq("user_id", userId).maybeSingle();
  if (error || !existing || existing.revoked_at) throw new DeveloperAdminError("API key not found or already revoked.", 404);
  await assertWorkspaceAccess(admin, existing.workspace_id ?? null, userId);
  const generated = generateApiKey();
  // Revoke first (rotation is a fresh key; the old secret dies immediately).
  await admin.from("developer_api_keys").update({ revoked_at: new Date().toISOString(), updated_at: new Date().toISOString() }).eq("id", keyId);
  const { data, error: insertError } = await admin.from("developer_api_keys").insert({
    user_id: userId,
    workspace_id: existing.workspace_id ?? null,
    name: existing.name,
    key_prefix: generated.prefix,
    key_hash: generated.hash,
    scopes: existing.scopes,
    expires_at: existing.expires_at ?? null,
  }).select("id, name, key_prefix, scopes, workspace_id, expires_at, revoked_at, last_used_at, created_at").single();
  if (insertError || !data) throw new DeveloperAdminError("Could not rotate API key.", 500);
  return { key: data as Record<string, any>, secret: generated.secret };
}

export async function createWebhookEndpoint(admin: Admin, input: {
  userId: string; workspaceId?: string | null; url: string; description?: string | null; events?: string[];
}): Promise<{ endpoint: Record<string, any>; secret: string }> {
  if (!validateWebhookUrlShape(input.url)) {
    throw new DeveloperAdminError("Webhook URL must be public HTTPS on port 443 without credentials, fragments, or IP literals.");
  }
  await assertWorkspaceAccess(admin, input.workspaceId ?? null, input.userId);
  try { await assertWebhookCap(admin, { userId: input.userId, workspaceId: input.workspaceId ?? null }); }
  catch (error) { if (error instanceof BillingError) throw new DeveloperAdminError(error.message, error.status); throw error; }
  const secret = generateWebhookSecret();
  let ciphertext: string;
  try { ciphertext = encryptWebhookSecret(secret); }
  catch { throw new DeveloperAdminError("Webhook secret encryption is not configured on the server (CLIPFORGE_WEBHOOK_ENCRYPTION_KEY).", 503); }
  const { data, error } = await admin.from("webhook_endpoints").insert({
    user_id: input.userId,
    workspace_id: input.workspaceId ?? null,
    url: input.url,
    description: input.description?.slice(0, 200) ?? null,
    events: normaliseEvents(input.events),
    secret_ciphertext: ciphertext,
  }).select("id, url, description, events, workspace_id, disabled_at, created_at, updated_at").single();
  if (error || !data) throw new DeveloperAdminError("Could not create webhook endpoint.", 500);
  return { endpoint: data as Record<string, any>, secret };
}

export async function rotateWebhookSecret(admin: Admin, endpointId: string, userId: string): Promise<{ endpoint: Record<string, any>; secret: string }> {
  const { data: existing, error } = await admin.from("webhook_endpoints").select("*")
    .eq("id", endpointId).eq("user_id", userId).maybeSingle();
  if (error || !existing) throw new DeveloperAdminError("Webhook endpoint not found.", 404);
  const secret = generateWebhookSecret();
  let ciphertext: string;
  try { ciphertext = encryptWebhookSecret(secret); }
  catch { throw new DeveloperAdminError("Webhook secret encryption is not configured on the server (CLIPFORGE_WEBHOOK_ENCRYPTION_KEY).", 503); }
  let previousHash: string | null = null;
  try { previousHash = hashWebhookSecret(decryptWebhookSecret(String(existing.secret_ciphertext))); } catch { previousHash = null; }
  const { data, error: updateError } = await admin.from("webhook_endpoints").update({
    secret_ciphertext: ciphertext,
    previous_secret_hash: previousHash,
    previous_secret_rotated_at: previousHash ? new Date().toISOString() : null,
    updated_at: new Date().toISOString(),
  }).eq("id", endpointId).eq("user_id", userId)
    .select("id, url, description, events, workspace_id, disabled_at, created_at, updated_at").single();
  if (updateError || !data) throw new DeveloperAdminError("Could not rotate webhook secret.", 500);
  return { endpoint: data as Record<string, any>, secret };
}

export async function queueTestEvent(admin: Admin, endpointId: string, userId: string): Promise<{ event_id: string; delivery_id: string }> {
  const { data: endpoint, error } = await admin.from("webhook_endpoints").select("*")
    .eq("id", endpointId).eq("user_id", userId).maybeSingle();
  if (error || !endpoint) throw new DeveloperAdminError("Webhook endpoint not found.", 404);
  const eventId = await emitDeveloperEvent(admin, {
    userId,
    workspaceId: endpoint.workspace_id ?? null,
    type: "test.ping",
    resourceType: "webhook_endpoint",
    resourceId: endpointId,
    status: "test",
    payload: { test: true, endpoint_id: endpointId },
    dedupeKey: `test:${endpointId}:${randomUUID()}`,
  });
  // Direct delivery to this endpoint even if its subscriptions exclude test.ping.
  let deliveryId: string | null = null;
  if (eventId) {
    const { data: existing } = await admin.from("webhook_deliveries").select("id")
      .eq("endpoint_id", endpointId).eq("event_id", eventId).maybeSingle();
    if (existing) deliveryId = String(existing.id);
    else {
      const { data: inserted } = await admin.from("webhook_deliveries").insert({
        user_id: userId, workspace_id: endpoint.workspace_id ?? null,
        endpoint_id: endpointId, event_id: eventId, event_type: "test.ping", status: "pending",
      }).select("id").single();
      deliveryId = inserted ? String(inserted.id) : null;
    }
  }
  if (!eventId || !deliveryId) throw new DeveloperAdminError("Could not queue test event. Is the developer migration applied?", 503);
  return { event_id: eventId, delivery_id: deliveryId };
}

export async function redeliverWebhookDelivery(admin: Admin, deliveryId: string, userId: string): Promise<void> {
  const { data: existing, error } = await admin.from("webhook_deliveries").select("id, status")
    .eq("id", deliveryId).eq("user_id", userId).maybeSingle();
  if (error || !existing) throw new DeveloperAdminError("Webhook delivery not found.", 404);
  if (existing.status === "succeeded") throw new DeveloperAdminError("This delivery already succeeded; redelivery would duplicate the event.", 409);
  const { error: updateError } = await admin.from("webhook_deliveries").update({
    status: "pending", attempts: 0, next_attempt_at: new Date().toISOString(),
    claimed_at: null, last_error: null, updated_at: new Date().toISOString(),
  }).eq("id", deliveryId).eq("user_id", userId);
  if (updateError) throw new DeveloperAdminError("Could not queue redelivery.", 500);
}
