import { authenticateDeveloperRequest, respond, v1Error, v1Json } from "@/lib/developer/auth";
import { cancelPostById, publishPostById, PublishError, retryPostById } from "@/lib/publishing/service";
import { isUuid } from "@/lib/developer/policy";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

async function ownedPost(ctx: any, id: string) {
  if (!isUuid(id)) return { error: v1Error(ctx, "validation_error", "Post id must be a UUID.", 422) };
  const { data: post } = await ctx.admin.from("publish_posts").select("*").eq("id", id).eq("user_id", ctx.userId).maybeSingle();
  if (!post) return { error: v1Error(ctx, "not_found", "Publish post not found.", 404) };
  return { post };
}

export async function GET(request: Request, { params }: { params: Promise<{ id: string }> }) {
  const authn = await authenticateDeveloperRequest(request);
  if ("response" in authn) return authn.response;
  const ctx = authn.ctx;
  const route = "/api/v1/publishing/posts/{id}";
  try {
    const { id } = await params;
    const owned: any = await ownedPost(ctx, id);
    if (owned.error) return respond(ctx, request, owned.error, route);
    return respond(ctx, request, v1Json(ctx, { data: { post: owned.post } }), route);
  } catch {
    return respond(ctx, request, v1Error(ctx, "internal_error", "Unexpected error loading post.", 500), route);
  }
}

/** Actions: publish (provider-confirmed), cancel, retry. Publishing stays
 *  behind the connected-account + Phase 5 claim machinery. */
export async function POST(request: Request, { params }: { params: Promise<{ id: string }> }) {
  const authn = await authenticateDeveloperRequest(request);
  if ("response" in authn) return authn.response;
  const ctx = authn.ctx;
  const route = "/api/v1/publishing/posts/{id}";
  try {
    const { id } = await params;
    const owned: any = await ownedPost(ctx, id);
    if (owned.error) return respond(ctx, request, owned.error, route);
    const body: any = await request.json().catch(() => ({}));
    const action = String(body?.action ?? "");
    if (action === "publish") {
      const status = await publishPostById(id);
      return respond(ctx, request, v1Json(ctx, { data: { status, provider_confirmed: status === "published" } }), route);
    }
    if (action === "cancel") {
      const cancelled = await cancelPostById(id);
      if (!cancelled) return respond(ctx, request, v1Error(ctx, "conflict", "Only draft, scheduled, or queued posts can be cancelled.", 409), route);
      return respond(ctx, request, v1Json(ctx, { data: { status: "cancelled" } }), route);
    }
    if (action === "retry") {
      const status = await retryPostById(id, body?.confirm_unknown_outcome === true);
      return respond(ctx, request, v1Json(ctx, { data: { status } }), route);
    }
    return respond(ctx, request, v1Error(ctx, "validation_error", "action must be publish, cancel, or retry.", 422), route);
  } catch (err) {
    if (err instanceof PublishError) return respond(ctx, request, v1Error(ctx, "conflict", err.message, 409, { category: err.category }), "/api/v1/publishing/posts/{id}");
    return respond(ctx, request, v1Error(ctx, "internal_error", "Publishing action failed.", 500), "/api/v1/publishing/posts/{id}");
  }
}
