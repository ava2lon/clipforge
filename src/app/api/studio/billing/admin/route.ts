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

import { auditBilling, manualGrant, refundTransaction } from "@/lib/billing/service";
import { isBillingAdminEmail } from "@/lib/billing/providers";
async function requireAdmin() {
  const user = await sessionUser();
  if (!user) return { response: NextResponse.json({ error: "Unauthorized" }, { status: 401 }) };
  if (!isBillingAdminEmail(user.email)) return { response: NextResponse.json({ error: "Billing administration requires an allowlisted admin account (BILLING_ADMIN_EMAILS)." }, { status: 403 }) };
  const a = adminOrResponse(); if ("response" in a) return a;
  return { user, admin: a.admin };
}
export async function GET() {
  const gate = await requireAdmin(); if ("response" in gate) return gate.response;
  try {
    const { data: txs, error } = await gate.admin.from("payment_transactions").select("amount_minor, currency, status");
    if (error) throw error;
    const revenue: Record<string, number> = {}; let succeeded = 0; let failed = 0;
    for (const tx of txs ?? []) {
      if (tx.status === "succeeded") { succeeded += 1; revenue[String(tx.currency)] = (revenue[String(tx.currency)] ?? 0) + (typeof tx.amount_minor === "number" ? tx.amount_minor : 0); }
      if (tx.status === "failed") failed += 1;
    }
    const { data: subs } = await gate.admin.from("subscriptions").select("status, plan_key");
    const byStatus: Record<string, number> = {}; const byPlan: Record<string, number> = {};
    for (const s of subs ?? []) { byStatus[String(s.status)] = (byStatus[String(s.status)] ?? 0) + 1; byPlan[String(s.plan_key)] = (byPlan[String(s.plan_key)] ?? 0) + 1; }
    const { data: audit } = await gate.admin.from("billing_audit_log").select("*").order("created_at", { ascending: false }).limit(20);
    const { data: plans } = await gate.admin.from("billing_plans").select("*").order("sort_order", { ascending: true });
    return NextResponse.json({ revenue_minor_by_currency: revenue, succeeded_transactions: succeeded, failed_transactions: failed, subscriptions_by_status: byStatus, subscriptions_by_plan: byPlan, plans: plans ?? [], audit_log: audit ?? [] }, { headers: { "Cache-Control": "no-store" } });
  } catch (error) { return billingErrorResponse(error); }
}
export async function POST(request: Request) {
  const gate = await requireAdmin(); if ("response" in gate) return gate.response;
  let body: any = null; try { body = await request.json(); } catch { return NextResponse.json({ error: "Request body must be valid JSON." }, { status: 400 }); }
  try {
    const action = String(body?.action ?? "");
    if (action === "configure_plan") {
      const planKey = String(body.plan_key ?? ""); if (!planKey) throw new BillingError("plan_key is required.", 400);
      const patch: Record<string, unknown> = { updated_at: new Date().toISOString() };
      for (const field of ["price_monthly_minor", "price_annual_minor"] as const) {
        if (field in body) { const v = body[field]; if (v !== null && (!Number.isInteger(v) || v < 0)) throw new BillingError(`${field} must be a non-negative integer (minor units) or null.`, 400); patch[field] = v; }
      }
      if ("currency" in body) { const c = String(body.currency ?? "").toUpperCase(); if (!/^[A-Z]{3}$/.test(c)) throw new BillingError("currency must be a 3-letter code.", 400); patch.currency = c; }
      if ("is_active" in body) patch.is_active = Boolean(body.is_active);
      const { data, error } = await gate.admin.from("billing_plans").update(patch).eq("key", planKey).select("*").single();
      if (error || !data) throw new BillingError("Could not update plan configuration.", 503);
      await auditBilling(gate.admin, { actorId: (gate as any).user.id, actorKind: "admin", action: "plan.configured", targetType: "billing_plan", targetId: planKey, payload: patch });
      return NextResponse.json({ plan: data });
    }
    if (action === "manual_grant") {
      const userId = String(body.user_id ?? ""); const planKey = String(body.plan_key ?? "");
      if (!userId || !planKey) throw new BillingError("user_id and plan_key are required.", 400);
      const sub = await manualGrant(gate.admin, { actorId: (gate as any).user.id, userId, workspaceId: typeof body.workspace_id === "string" ? body.workspace_id : null, planKey, interval: body.interval === "annual" ? "annual" : "monthly" });
      return NextResponse.json({ subscription: { id: sub.id, plan_key: sub.plan_key, status: sub.status, current_period_end: sub.current_period_end } });
    }
    if (action === "refund") {
      const transactionId = String(body.transaction_id ?? ""); if (!transactionId) throw new BillingError("transaction_id is required.", 400);
      const refund = await refundTransaction(gate.admin, { actorId: (gate as any).user.id, transactionId, reason: typeof body.reason === "string" ? body.reason : undefined });
      return NextResponse.json({ refund });
    }
    throw new BillingError("Unknown admin action. Use configure_plan, manual_grant, or refund.", 400);
  } catch (error) { return billingErrorResponse(error); }
}
