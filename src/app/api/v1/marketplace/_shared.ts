import { respond, v1Error, migrationPendingV1 } from "@/lib/developer/auth";
import { MarketplaceError, isMarketplaceMigrationPendingError } from "@/lib/marketplace/service";
export function marketplaceFail(ctx: any, request: Request, error: unknown, route: string) {
  if (error instanceof MarketplaceError) {
    const code = error.status === 404 ? "not_found" : error.status === 403 ? "forbidden" : error.status === 402 ? "quota_exceeded" : error.status === 409 ? "conflict" : error.status >= 500 ? "upstream_unavailable" : "validation_error";
    return respond(ctx, request, v1Error(ctx, code as any, error.message, error.status), route);
  }
  if (isMarketplaceMigrationPendingError(error)) return respond(ctx, request, migrationPendingV1(ctx), route);
  console.error("Public marketplace API failed:", error);
  return respond(ctx, request, v1Error(ctx, "internal_error", "Marketplace operation failed.", 500), route);
}
export async function resolveResourceId(admin: any, idOrSlug: string): Promise<string | null> {
  const isUuid = /^[0-9a-fA-F]{8}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{12}$/.test(idOrSlug);
  const q = admin.from("marketplace_resources").select("id"); const { data } = isUuid ? await q.eq("id", idOrSlug).maybeSingle() : await q.eq("slug", idOrSlug).maybeSingle();
  return data?.id ?? null;
}
