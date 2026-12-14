import { authenticateDeveloperRequest, migrationPendingV1, respond, v1Error, v1Json } from "@/lib/developer/auth";
import { pageMeta, parsePagination, isUuid } from "@/lib/developer/policy";
import { getMembership, isMigrationPendingError } from "@/lib/workspaces/access";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function GET(request: Request, { params }: { params: Promise<{ id: string }> }) {
  const authn = await authenticateDeveloperRequest(request);
  if ("response" in authn) return authn.response;
  const ctx = authn.ctx;
  const route = "/api/v1/workspaces/{id}/projects";
  try {
    const { id } = await params;
    if (!isUuid(id)) return respond(ctx, request, v1Error(ctx, "validation_error", "Workspace id must be a UUID.", 422), route);
    if (ctx.workspaceId && ctx.workspaceId !== id) return respond(ctx, request, v1Error(ctx, "forbidden", "This API key is scoped to a different workspace.", 403), route);
    const membership = await getMembership(ctx.admin, id, ctx.userId);
    if (!membership) {
      // Distinguish "migration not applied" from "not a member" when possible.
      const { error } = await ctx.admin.from("workspaces").select("id").eq("id", id).maybeSingle();
      if (error && isMigrationPendingError(error)) return respond(ctx, request, migrationPendingV1(ctx), route);
      return respond(ctx, request, v1Error(ctx, "forbidden", "You are not a member of this workspace.", 403), route);
    }
    const { limit, offset } = parsePagination(new URL(request.url).searchParams);
    const { data, count, error } = await ctx.admin.from("projects")
      .select("id, user_id, title, status, client_id, access_restricted, created_at, updated_at", { count: "exact" })
      .eq("workspace_id", id).order("created_at", { ascending: false }).range(offset, offset + limit - 1);
    if (error) return respond(ctx, request, v1Error(ctx, "upstream_unavailable", "Could not list workspace projects.", 503), route);
    return respond(ctx, request, v1Json(ctx, { data: { projects: data ?? [] }, meta: pageMeta(limit, offset, count ?? null) }), route);
  } catch {
    return respond(ctx, request, v1Error(ctx, "internal_error", "Unexpected error listing workspace projects.", 500), route);
  }
}
