import { NextResponse } from "next/server";
import { authenticateDeveloperRequest, respond, v1Error, v1Json, migrationPendingV1 } from "@/lib/developer/auth";
import { BillingError, buildBillingOverview, isBillingMigrationPendingError } from "@/lib/billing/service";
export const runtime = "nodejs"; export const dynamic = "force-dynamic";
function fail(ctx: any, request: Request, error: unknown, route: string) {
  if (error instanceof BillingError) return respond(ctx, request, v1Error(ctx, error.status === 404 ? "not_found" : error.status === 403 ? "forbidden" : "validation_error", error.message, error.status), route);
  if (isBillingMigrationPendingError(error)) return respond(ctx, request, migrationPendingV1(ctx), route);
  console.error("Public billing API failed:", error);
  return respond(ctx, request, v1Error(ctx, "internal_error", "Billing operation failed.", 500), route);
}

export async function GET(request: Request) {
  const authn = await authenticateDeveloperRequest(request); if ("response" in authn) return authn.response;
  const ctx = authn.ctx;
  try {
    const overview = await buildBillingOverview(ctx.admin, { userId: ctx.userId, workspaceId: ctx.workspaceId });
    if (overview.migration_pending) return respond(ctx, request, migrationPendingV1(ctx), "/api/v1/subscription");
    return respond(ctx, request, v1Json(ctx, { data: { subscription: overview.subscription, plan: overview.plan, usage: overview.usage, providers: overview.providers } }), "/api/v1/subscription");
  } catch (error) { return fail(ctx, request, error, "/api/v1/subscription"); }
}
