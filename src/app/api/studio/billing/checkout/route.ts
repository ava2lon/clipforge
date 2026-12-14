import { NextResponse } from "next/server";
import { createClient } from "@/lib/supabase/server";
import { createAdminClient } from "@/lib/supabase/admin";
import { BillingError, isBillingMigrationPendingError } from "@/lib/billing/service";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

async function sessionUser() {
  const supabase = await createClient();
  const { data: { user }, error } = await supabase.auth.getUser();
  if (error || !user) return null;
  return user;
}
function adminOrResponse() {
  try { return { admin: createAdminClient() }; } catch { return { response: NextResponse.json({ error: "Billing service is not configured." }, { status: 503 }) }; }
}
function billingErrorResponse(error: unknown) {
  if (error instanceof BillingError) return NextResponse.json({ error: error.message, code: "billing_error" }, { status: error.status });
  if (isBillingMigrationPendingError(error)) return NextResponse.json({ error: "Billing tables are not installed yet. Apply supabase/migrations/billing_phase13.sql.", code: "migration_pending", migrationPending: true }, { status: 503 });
  console.error("Billing route failed:", error);
  return NextResponse.json({ error: "Billing operation failed." }, { status: 500 });
}
function workspaceParam(request: Request): string | null {
  try { return new URL(request.url).searchParams.get("workspace_id"); } catch { return null; }
}

import { createCheckout, assertWorkspaceBillingRole } from "@/lib/billing/service";
export async function POST(request: Request) {
  const user = await sessionUser(); if (!user) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  const a = adminOrResponse(); if ("response" in a) return a.response;
  let body: any = null; try { body = await request.json(); } catch { return NextResponse.json({ error: "Request body must be valid JSON." }, { status: 400 }); }
  if (!body || typeof body !== "object") return NextResponse.json({ error: "Request body must be a JSON object." }, { status: 400 });
  if ("amount" in body || "amount_minor" in body || "price" in body || "entitlements" in body || "plan" in body && typeof body.plan === "number") {
    return NextResponse.json({ error: "Clients must not supply prices, amounts, or entitlements. Choose a plan key only." }, { status: 400 });
  }
  const planKey = typeof body.plan_key === "string" ? body.plan_key.trim() : "";
  if (!planKey || planKey.length > 40) return NextResponse.json({ error: "plan_key is required." }, { status: 400 });
  const workspaceId = typeof body.workspace_id === "string" ? body.workspace_id : null;
  try {
    if (workspaceId) await assertWorkspaceBillingRole(a.admin, workspaceId, user.id);
    const origin = new URL(request.url).origin;
    const result = await createCheckout(a.admin, { userId: user.id, email: user.email ?? "", workspaceId, planKey, interval: body.interval === "annual" ? "annual" : "monthly", callbackUrl: `${origin}/billing?checkout=return` });
    return NextResponse.json(result, { status: 201, headers: { "Cache-Control": "no-store" } });
  } catch (error) { return billingErrorResponse(error); }
}
