import "server-only";

/**
 * Developer API-key authentication for /api/v1 (Phase 12).
 * Keys resolve to (user, optional workspace, scopes); workspace membership
 * is re-checked per request. Usage is recorded per request (metadata only)
 * and drives the per-key fixed-window rate limit. Quota for processing
 * remains the owner user's existing reservation ledger — keys never mint
 * separate allocations.
 */
import { NextResponse } from "next/server";
import { createAdminClient } from "@/lib/supabase/admin";
import { getMembership, isMigrationPendingError, type ProjectRow } from "@/lib/workspaces/access";
import { projectAccessForUser, type ProjectAccess } from "@/lib/workspaces/access";
import { hashApiKey } from "./crypto";
import { errorEnvelope, rateWindowDecision, scopeAllows, type DeveloperErrorCode } from "./policy";
import { apiMonthlyCapState } from "@/lib/billing/service";

export const runtime = "nodejs";

type Admin = ReturnType<typeof createAdminClient>;

export type DeveloperContext = {
  admin: Admin;
  userId: string;
  workspaceId: string | null;
  apiKeyId: string;
  scopes: string[];
  correlationId: string;
  rateLimit: number;
  rateRemaining: number;
};

const CORRELATION_RE = /^[A-Za-z0-9._-]{1,64}$/;

export function getCorrelationId(request: Request): string {
  const header = request.headers.get("x-correlation-id");
  if (header && CORRELATION_RE.test(header.trim())) return header.trim();
  return crypto.randomUUID().replace(/-/g, "").slice(0, 16);
}

export function rateLimitPerMinute(): number {
  const raw = Number(process.env.CLIPFORGE_API_RATE_PER_MINUTE ?? 120);
  return Number.isFinite(raw) && raw > 0 ? Math.min(10000, Math.trunc(raw)) : 120;
}

export function v1Json(ctx: DeveloperContext | { correlationId: string }, payload: unknown, status = 200, extraHeaders: Record<string, string> = {}): NextResponse {
  const headers: Record<string, string> = {
    "Cache-Control": "no-store",
    "X-Content-Type-Options": "nosniff",
    "X-Correlation-ID": ctx.correlationId,
    ...extraHeaders,
  };
  if ("rateLimit" in ctx) {
    headers["X-RateLimit-Limit"] = String(ctx.rateLimit);
    headers["X-RateLimit-Remaining"] = String(ctx.rateRemaining);
  }
  return NextResponse.json(payload, { status, headers });
}

export function v1Error(
  ctx: DeveloperContext | { correlationId: string },
  code: DeveloperErrorCode,
  message: string,
  status: number,
  extra: Record<string, unknown> = {},
  extraHeaders: Record<string, string> = {},
): NextResponse {
  return v1Json(ctx, errorEnvelope(code, message, ctx.correlationId, extra), status, extraHeaders);
}

export function migrationPendingV1(ctx: DeveloperContext | { correlationId: string }): NextResponse {
  return v1Error(ctx, "migration_pending", "Developer platform tables are not installed yet. Apply supabase/migrations/developer_platform_phase12.sql (after workspace_phase10.sql), then retry.", 503, { migration_pending: true });
}

function extractApiKey(request: Request): string | null {
  const auth = request.headers.get("authorization") ?? "";
  const bearer = /^Bearer\s+(.+)$/i.exec(auth.trim())?.[1]?.trim();
  if (bearer) return bearer;
  return request.headers.get("x-api-key")?.trim() || null;
}

export type AuthResult = { ctx: DeveloperContext } | { response: NextResponse };

export async function authenticateDeveloperRequest(request: Request): Promise<AuthResult> {
  const correlationId = getCorrelationId(request);
  const base = { correlationId };
  const secret = extractApiKey(request);
  if (!secret || !secret.startsWith("cf_") || secret.length < 20 || secret.length > 256) {
    return { response: v1Error(base, "unauthorized", "A valid ClipForge developer API key is required (Authorization: Bearer cf_live_...).", 401) };
  }
  let admin: Admin;
  try {
    admin = createAdminClient();
  } catch {
    return { response: v1Error(base, "upstream_unavailable", "Developer API service is not configured.", 503) };
  }
  const { data: keyRow, error } = await admin
    .from("developer_api_keys")
    .select("id, user_id, workspace_id, scopes, expires_at, revoked_at, last_used_at")
    .eq("key_hash", hashApiKey(secret))
    .maybeSingle();
  if (error) {
    if (isMigrationPendingError(error)) return { response: migrationPendingV1(base) };
    console.error("Developer API key lookup failed:", error.message);
    return { response: v1Error(base, "upstream_unavailable", "Developer API is temporarily unavailable.", 503) };
  }
  if (!keyRow || keyRow.revoked_at || (keyRow.expires_at && new Date(keyRow.expires_at).getTime() <= Date.now())) {
    return { response: v1Error(base, "unauthorized", "This API key is invalid, revoked, or expired.", 401) };
  }
  const scopes = Array.isArray(keyRow.scopes) ? keyRow.scopes.map(String) : [];
  if (!scopeAllows(scopes, request.method)) {
    const ctxStub: DeveloperContext = { admin, userId: String(keyRow.user_id), workspaceId: keyRow.workspace_id ?? null, apiKeyId: String(keyRow.id), scopes, correlationId, rateLimit: rateLimitPerMinute(), rateRemaining: 0 };
    return { response: await recordAndRespond(ctxStub, v1Error(ctxStub, "insufficient_scope", "This API key does not have permission for this operation. Use an execute-scope key.", 403), "/api/v1") };
  }

  let workspaceId: string | null = keyRow.workspace_id ?? null;
  if (workspaceId) {
    const { data: ws, error: wsError } = await admin.from("workspaces").select("id, archived_at").eq("id", workspaceId).maybeSingle();
    if (wsError) {
      if (isMigrationPendingError(wsError)) return { response: migrationPendingV1(base) };
      return { response: v1Error(base, "upstream_unavailable", "Could not verify workspace access.", 503) };
    }
    if (!ws || ws.archived_at) {
      return { response: v1Error(base, "forbidden", "This key's workspace is unavailable.", 403) };
    }
    const membership = await getMembership(admin, workspaceId, String(keyRow.user_id));
    if (!membership) {
      return { response: v1Error(base, "forbidden", "The key owner is no longer a member of this workspace.", 403) };
    }
  }

  const limit = rateLimitPerMinute();
  const windowStart = new Date(Date.now() - 60_000).toISOString();
  const { count } = await admin
    .from("developer_api_usage")
    .select("id", { count: "exact", head: true })
    .eq("api_key_id", keyRow.id)
    .gte("created_at", windowStart);
  const decision = rateWindowDecision(count ?? 0, limit);
  const ctx: DeveloperContext = {
    admin, userId: String(keyRow.user_id), workspaceId, apiKeyId: String(keyRow.id),
    scopes, correlationId, rateLimit: limit, rateRemaining: decision.remaining,
  };

  // Throttled last-used touch (at most once a minute per key).
  const lastUsed = keyRow.last_used_at ? new Date(keyRow.last_used_at).getTime() : 0;
  if (Date.now() - lastUsed > 60_000) {
    await admin.from("developer_api_keys").update({ last_used_at: new Date().toISOString() }).eq("id", keyRow.id);
  }

  if (!decision.allowed) {
    const response = v1Error(ctx, "rate_limited", "API rate limit exceeded for this key. Retry after the window resets.", 429, { retryable: true }, { "Retry-After": "60" });
    return { response: await recordUsage(ctx, response, "/api/v1") };
  }
  // Phase 13 monthly plan cap (per user/workspace scope, not per key — keys
  // cannot multiply the allocation). Fails open only while billing tables
  // are absent; legacy profile processing quota still applies in jobs.
  const monthly = await apiMonthlyCapState(admin, { userId: ctx.userId, workspaceId });
  if (!monthly.allowed) {
    const response = v1Error(ctx, "quota_exceeded", "Monthly API request allowance reached for this plan. Upgrade the subscription or wait for the next billing period.", 429, { retryable: false, monthly_limit: monthly.limit, period_start: monthly.periodStart }, { "Retry-After": "3600" });
    return { response: await recordUsage(ctx, response, "/api/v1") };
  }
  return { ctx };
}

export async function recordUsage(ctx: DeveloperContext, response: NextResponse, routeTemplate: string): Promise<NextResponse> {
  try {
    await ctx.admin.from("developer_api_usage").insert({
      api_key_id: ctx.apiKeyId,
      user_id: ctx.userId,
      workspace_id: ctx.workspaceId,
      method: "REQ",
      route: routeTemplate.slice(0, 160),
      status: response.status,
      correlation_id: ctx.correlationId,
    });
  } catch {
    // Usage accounting must never break the API response path; rate limits
    // also have the in-process/backstop behaviour documented in the audit.
  }
  return response;
}

export async function recordAndRespond(ctx: DeveloperContext, response: NextResponse, routeTemplate: string): Promise<NextResponse> {
  // Method is patched by respond() callers; keep a generic marker here.
  return recordUsage(ctx, response, routeTemplate);
}

/** Record usage with the real HTTP method and return the response. */
export async function respond(ctx: DeveloperContext, request: Request, response: NextResponse, routeTemplate: string): Promise<NextResponse> {
  try {
    await ctx.admin.from("developer_api_usage").insert({
      api_key_id: ctx.apiKeyId,
      user_id: ctx.userId,
      workspace_id: ctx.workspaceId,
      method: request.method.toUpperCase().slice(0, 10),
      route: routeTemplate.slice(0, 160),
      status: response.status,
      correlation_id: ctx.correlationId,
    });
  } catch { /* see recordUsage */ }
  return response;
}

/**
 * Resolve project access for a developer key: the key owner must own the
 * project, or (for workspace keys / workspace projects) be a workspace
 * member with access via the Phase 10 rules. Workspace-key scope: a key
 * bound to workspace A can only touch projects in workspace A unless the
 * user owns the project personally.
 */
export async function resolveDeveloperProject(
  ctx: DeveloperContext,
  projectId: string,
): Promise<{ project: ProjectRow; access: ProjectAccess } | { response: NextResponse }> {
  const { data: project, error } = await ctx.admin
    .from("projects")
    .select("id, user_id, workspace_id, client_id, access_restricted, title, status, storage_path, created_at, updated_at")
    .eq("id", projectId)
    .maybeSingle();
  if (error) {
    if (isMigrationPendingError(error)) return { response: migrationPendingV1(ctx) };
    return { response: v1Error(ctx, "upstream_unavailable", "Could not load the project.", 503) };
  }
  if (!project) return { response: v1Error(ctx, "not_found", "Project not found.", 404) };
  const row = project as unknown as ProjectRow;
  if (ctx.workspaceId && row.user_id !== ctx.userId && row.workspace_id !== ctx.workspaceId) {
    return { response: v1Error(ctx, "forbidden", "This API key is scoped to a different workspace.", 403) };
  }
  const access = await projectAccessForUser(ctx.admin, row, ctx.userId);
  if (!access) return { response: v1Error(ctx, "forbidden", "You do not have access to this project.", 403) };
  return { project: row, access };
}

export function requireProjectRole(access: ProjectAccess, minimum: "viewer" | "editor"): boolean {
  const rank: Record<string, number> = { viewer: 1, reviewer: 2, editor: 3, admin: 4, owner: 5 };
  return (rank[access.effectiveRole] ?? 0) >= rank[minimum];
}
