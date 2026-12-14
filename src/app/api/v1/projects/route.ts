import { NextResponse } from "next/server";

import { authenticateDeveloperRequest, getCorrelationId, migrationPendingV1, respond, v1Error, v1Json } from "@/lib/developer/auth";
import { pageMeta, parsePagination } from "@/lib/developer/policy";
import { getMembership, isMigrationPendingError } from "@/lib/workspaces/access";
import { can, isUuid } from "@/lib/workspaces/roles";
import { assertProjectCap, BillingError } from "@/lib/billing/service";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const SELECT = "id, user_id, title, status, workspace_id, client_id, storage_path, created_at, updated_at";

export async function GET(request: Request) {
  const authn = await authenticateDeveloperRequest(request);
  if ("response" in authn) return authn.response;
  const ctx = authn.ctx;
  try {
    const url = new URL(request.url);
    const { limit, offset } = parsePagination(url.searchParams);
    const workspaceParam = url.searchParams.get("workspace_id");
    let query = ctx.admin.from("projects").select(SELECT, { count: "exact" }).order("created_at", { ascending: false }).range(offset, offset + limit - 1);
    if (workspaceParam) {
      if (!isUuid(workspaceParam)) return respond(ctx, request, v1Error(ctx, "validation_error", "workspace_id must be a UUID.", 422), "/api/v1/projects");
      if (ctx.workspaceId && workspaceParam !== ctx.workspaceId) return respond(ctx, request, v1Error(ctx, "forbidden", "This API key is scoped to a different workspace.", 403), "/api/v1/projects");
      const membership = await getMembership(ctx.admin, workspaceParam, ctx.userId);
      if (!membership) return respond(ctx, request, v1Error(ctx, "forbidden", "You are not a member of this workspace.", 403), "/api/v1/projects");
      query = query.eq("workspace_id", workspaceParam);
    } else if (ctx.workspaceId) {
      query = query.eq("workspace_id", ctx.workspaceId);
    } else {
      query = query.eq("user_id", ctx.userId);
    }
    const { data, count, error } = await query;
    if (error) {
      if (isMigrationPendingError(error)) return respond(ctx, request, migrationPendingV1(ctx), "/api/v1/projects");
      return respond(ctx, request, v1Error(ctx, "upstream_unavailable", "Could not list projects.", 503), "/api/v1/projects");
    }
    return respond(ctx, request, v1Json(ctx, { data: { projects: data ?? [] }, meta: pageMeta(limit, offset, count ?? null) }), "/api/v1/projects");
  } catch {
    return respond(ctx, request, v1Error(ctx, "internal_error", "Unexpected error listing projects.", 500), "/api/v1/projects");
  }
}

export async function POST(request: Request) {
  const authn = await authenticateDeveloperRequest(request);
  if ("response" in authn) return authn.response;
  const ctx = authn.ctx;
  try {
    const body: any = await request.json().catch(() => null);
    const title = typeof body?.title === "string" ? body.title.trim() : "";
    if (!title || title.length > 200) return respond(ctx, request, v1Error(ctx, "validation_error", "title is required (max 200 characters).", 422), "/api/v1/projects");
    const workspaceId: string | null = typeof body?.workspace_id === "string" ? body.workspace_id : ctx.workspaceId;
    if (workspaceId && !isUuid(workspaceId)) return respond(ctx, request, v1Error(ctx, "validation_error", "workspace_id must be a UUID.", 422), "/api/v1/projects");
    if (workspaceId) {
      const membership = await getMembership(ctx.admin, workspaceId, ctx.userId);
      if (!membership || !can(membership.role, "projects.create")) {
        return respond(ctx, request, v1Error(ctx, "forbidden", "You do not have permission to create projects in this workspace.", 403), "/api/v1/projects");
      }
    }
    try { await assertProjectCap(ctx.admin, { userId: ctx.userId, workspaceId }); }
    catch (error) {
      if (error instanceof BillingError) return respond(ctx, request, v1Error(ctx, "quota_exceeded", error.message, 402), "/api/v1/projects");
      throw error;
    }
    const row: Record<string, unknown> = { user_id: ctx.userId, title };
    if (workspaceId) row.workspace_id = workspaceId;
    const { data, error } = await ctx.admin.from("projects").insert(row).select(SELECT).single();
    if (error) {
      if (isMigrationPendingError(error)) return respond(ctx, request, migrationPendingV1(ctx), "/api/v1/projects");
      return respond(ctx, request, v1Error(ctx, "upstream_unavailable", "Could not create project.", 503), "/api/v1/projects");
    }
    return respond(ctx, request, v1Json(ctx, { data: { project: data } }, 201), "/api/v1/projects");
  } catch {
    return respond(ctx, request, v1Error(ctx, "internal_error", "Unexpected error creating project.", 500), "/api/v1/projects");
  }
}
