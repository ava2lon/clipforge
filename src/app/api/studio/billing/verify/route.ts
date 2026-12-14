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

import { verifyAndActivate, assertWorkspaceBillingRole } from "@/lib/billing/service";
import { configuredProviderName } from "@/lib/billing/providers";
export async function POST(request: Request) {
  const user = await sessionUser(); if (!user) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  const a = adminOrResponse(); if ("response" in a) return a.response;
  let body: any = null; try { body = await request.json(); } catch { return NextResponse.json({ error: "Request body must be valid JSON." }, { status: 400 }); }
  const reference = typeof body?.reference === "string" ? body.reference.trim() : "";
  if (!reference || reference.length > 200) return NextResponse.json({ error: "reference is required." }, { status: 400 });
  const providerName = configuredProviderName();
  if (!providerName) return NextResponse.json({ error: "No payment provider is configured." }, { status: 503 });
  try {
    const { data: tx } = await a.admin.from("payment_transactions").select("user_id, workspace_id").eq("provider", providerName).eq("provider_reference", reference).maybeSingle();
    if (!tx) return NextResponse.json({ error: "Payment transaction not found." }, { status: 404 });
    if (tx.workspace_id) await assertWorkspaceBillingRole(a.admin, String(tx.workspace_id), user.id);
    else if (String(tx.user_id) !== user.id) return NextResponse.json({ error: "This transaction belongs to another account." }, { status: 403 });
    const result = await verifyAndActivate(a.admin, { providerName, reference, actorId: user.id, actorKind: "user" });
    return NextResponse.json({ transaction: { id: result.transaction.id, status: result.transaction.status, kind: result.transaction.kind, plan_key: result.transaction.plan_key }, subscription_plan: result.subscription?.plan_key ?? null, already_applied: result.alreadyApplied }, { headers: { "Cache-Control": "no-store" } });
  } catch (error) { return billingErrorResponse(error); }
}
