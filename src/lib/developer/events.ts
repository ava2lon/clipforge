import "server-only";

/**
 * Developer event outbox (Phase 12). Emission is best-effort at call sites:
 * it must never fail the underlying job/publish operation. Recording is
 * deduped by `dedupe_key`; fan-out creates one delivery per subscribed
 * endpoint. Delivery itself is asynchronous (cron tick) — never inline.
 */
import { createAdminClient } from "@/lib/supabase/admin";
import { EVENT_TYPES, type DeveloperEventType } from "./policy";

type Admin = ReturnType<typeof createAdminClient>;

export type DeveloperEventInput = {
  userId: string;
  workspaceId?: string | null;
  type: DeveloperEventType | string;
  projectId?: string | null;
  resourceType?: string | null;
  resourceId?: string | null;
  status?: string | null;
  correlationId?: string | null;
  payload?: Record<string, unknown>;
  dedupeKey: string;
};

export function buildEventEnvelope(eventRow: Record<string, any>): Record<string, unknown> {
  return {
    id: eventRow.id,
    type: eventRow.type,
    api_version: eventRow.api_version,
    timestamp: eventRow.created_at,
    workspace_id: eventRow.workspace_id ?? null,
    project_id: eventRow.project_id ?? null,
    resource_type: eventRow.resource_type ?? null,
    resource_id: eventRow.resource_id ?? null,
    status: eventRow.status ?? null,
    correlation_id: eventRow.correlation_id ?? null,
    data: eventRow.payload ?? {},
  };
}

export async function emitDeveloperEvent(admin: Admin, input: DeveloperEventInput): Promise<string | null> {
  if (!(EVENT_TYPES as readonly string[]).includes(input.type)) return null;
  const { data: inserted, error } = await admin
    .from("developer_events")
    .upsert(
      {
        user_id: input.userId,
        workspace_id: input.workspaceId ?? null,
        type: input.type,
        project_id: input.projectId ?? null,
        resource_type: input.resourceType ?? null,
        resource_id: input.resourceId ? String(input.resourceId).slice(0, 200) : null,
        status: input.status ?? null,
        correlation_id: input.correlationId ?? null,
        dedupe_key: input.dedupeKey.slice(0, 300),
        payload: input.payload ?? {},
      },
      { onConflict: "dedupe_key", ignoreDuplicates: true },
    )
    .select("id")
    .maybeSingle();
  if (error) {
    // Migration pending or transient store failure: events are best-effort
    // side effects; the underlying operation has already succeeded durably.
    const code = (error as { code?: string }).code ?? "";
    if (!["42P01", "42703", "PGRST205", "PGRST204"].includes(code)) {
      console.error("Developer event emission failed:", input.type, error.message);
    }
    return null;
  }
  if (!inserted?.id) return null; // deduped replay
  const eventId = String(inserted.id);

  // Fan out to subscribed endpoints: the event owner's endpoints in scope,
  // plus any workspace endpoint for the same workspace (owner re-checked
  // again at delivery time).
  let query = admin
    .from("webhook_endpoints")
    .select("id, events, workspace_id")
    .is("disabled_at", null);
  query = input.workspaceId
    ? query.or(`user_id.eq.${input.userId},workspace_id.eq.${input.workspaceId}`)
    : query.eq("user_id", input.userId);
  const { data: endpoints } = await query;
  const rows = (endpoints ?? [])
    .filter((ep: any) => {
      const events: string[] = Array.isArray(ep.events) ? ep.events.map(String) : [];
      return events.length === 0 || events.includes(input.type); // empty = all events
    })
    .map((ep: any) => ({
      user_id: ep.user_id ?? input.userId,
      workspace_id: ep.workspace_id ?? input.workspaceId ?? null,
      endpoint_id: ep.id,
      event_id: eventId,
      event_type: input.type,
      status: "pending",
    }));
  // user_id for workspace endpoints belongs to the endpoint owner, not the actor:
  if (rows.length) {
    const { data: full } = await admin.from("webhook_endpoints").select("id, user_id, workspace_id").in("id", rows.map((r: any) => r.endpoint_id));
    const byId = new Map((full ?? []).map((r: any) => [r.id, r]));
    for (const row of rows as any[]) {
      const ep = byId.get(row.endpoint_id);
      if (ep) { row.user_id = ep.user_id; row.workspace_id = ep.workspace_id; }
    }
    const { error: fanoutError } = await admin.from("webhook_deliveries").insert(rows);
    if (fanoutError) console.error("Webhook fan-out failed:", fanoutError.message);
  }
  return eventId;
}

/** Best-effort wrapper used at lifecycle points outside the developer tier. */
export async function emitDeveloperEventBestEffort(input: DeveloperEventInput): Promise<void> {
  try {
    const admin = createAdminClient();
    await emitDeveloperEvent(admin, input);
  } catch {
    // Eventing is never allowed to break the primary operation.
  }
}
