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

import { createCheckout } from "@/lib/billing/service";
export async function POST(request: Request) {
  const authn = await authenticateDeveloperRequest(request); if ("response" in authn) return authn.response;
  const ctx = authn.ctx;
  let body: any = null; try { body = await request.json(); } catch { return respond(ctx, request, v1Error(ctx, "validation_error", "Request body must be valid JSON.", 422), "/api/v1/subscription/checkout"); }
  if (body && ("amount" in body || "amount_minor" in body || "price" in body || "entitlements" in body)) {
    return respond(ctx, request, v1Error(ctx, "validation_error", "Clients must not supply prices, amounts, or entitlements.", 422), "/api/v1/subscription/checkout");
  }
  const planKey = typeof body?.plan_key === "string" ? body.plan_key.trim() : "";
  if (!planKey) return respond(ctx, request, v1Error(ctx, "validation_error", "plan_key is required.", 422), "/api/v1/subscription/checkout");
  try {
    const { data } = await ctx.admin.auth.admin.getUserById(ctx.userId);
    const email = data?.user?.email ?? "";
    const callback = process.env.BILLING_CALLBACK_URL?.trim() || `${new URL(request.url).origin}/billing?checkout=return`;
    const result = await createCheckout(ctx.admin, { userId: ctx.userId, email, workspaceId: ctx.workspaceId, planKey, interval: body?.interval === "annual" ? "annual" : "monthly", callbackUrl: callback });
    return respond(ctx, request, v1Json(ctx, { data: result }, 201), "/api/v1/subscription/checkout");
  } catch (error) { return fail(ctx, request, error, "/api/v1/subscription/checkout"); }
}
