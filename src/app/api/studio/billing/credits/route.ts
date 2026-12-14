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

import { buildBillingOverview, assertWorkspaceBillingRole } from "@/lib/billing/service";
export async function GET(request: Request) {
  const user = await sessionUser(); if (!user) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  const a = adminOrResponse(); if ("response" in a) return a.response;
  try {
    const workspaceId = workspaceParam(request);
    if (workspaceId) await assertWorkspaceBillingRole(a.admin, workspaceId, user.id);
    const overview = await buildBillingOverview(a.admin, { userId: user.id, workspaceId });
    return NextResponse.json({ balance_minutes: overview.credits.balance_minutes, transactions: overview.credits.transactions });
  } catch (error) { return billingErrorResponse(error); }
}
