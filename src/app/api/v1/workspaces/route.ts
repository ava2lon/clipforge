import { authenticateDeveloperRequest, migrationPendingV1, respond, v1Error, v1Json } from "@/lib/developer/auth";
import { isMigrationPendingError } from "@/lib/workspaces/access";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

/** List workspaces the key owner belongs to (Phase 10 migration gated). */
export async function GET(request: Request) {
  const authn = await authenticateDeveloperRequest(request);
  if ("response" in authn) return authn.response;
  const ctx = authn.ctx;
  const route = "/api/v1/workspaces";
  try {
    if (ctx.workspaceId) {
      const { data: ws, error } = await ctx.admin.from("workspaces").select("id, name, kind, owner_id, created_at").eq("id", ctx.workspaceId).maybeSingle();
      if (error) {
        if (isMigrationPendingError(error)) return respond(ctx, request, migrationPendingV1(ctx), route);
        return respond(ctx, request, v1Error(ctx, "upstream_unavailable", "Could not load workspace.", 503), route);
      }
      return respond(ctx, request, v1Json(ctx, { data: { workspaces: ws ? [ws] : [] } }), route);
    }
    const { data: members, error } = await ctx.admin.from("workspace_members")
      .select("workspace_id, role, is_external, client_id").eq("user_id", ctx.userId);
    if (error) {
      if (isMigrationPendingError(error)) return respond(ctx, request, migrationPendingV1(ctx), route);
      return respond(ctx, request, v1Error(ctx, "upstream_unavailable", "Could not list workspaces.", 503), route);
    }
    const ids = (members ?? []).map((m: any) => m.workspace_id);
    const { data: workspaces } = ids.length
      ? await ctx.admin.from("workspaces").select("id, name, kind, owner_id, created_at").in("id", ids)
      : { data: [] as any[] };
    const byId = new Map((workspaces ?? []).map((w: any) => [w.id, w]));
    const list = (members ?? []).map((m: any) => ({ ...(byId.get(m.workspace_id) ?? { id: m.workspace_id }), role: m.role, is_external: m.is_external, client_id: m.client_id }));
    return respond(ctx, request, v1Json(ctx, { data: { workspaces: list } }), route);
  } catch {
    return respond(ctx, request, v1Error(ctx, "internal_error", "Unexpected error listing workspaces.", 500), route);
  }
}
