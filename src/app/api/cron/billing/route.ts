import { timingSafeEqual } from "node:crypto";
import { NextRequest, NextResponse } from "next/server";
import { createAdminClient } from "@/lib/supabase/admin";
import { processBillingCron, isBillingMigrationPendingError } from "@/lib/billing/service";
export const runtime = "nodejs";
export const dynamic = "force-dynamic";
function isAuthorized(request: NextRequest): boolean {
  const expected = process.env.CRON_SECRET; const authorization = request.headers.get("authorization") || ""; const prefix = "Bearer ";
  if (!expected || !authorization.startsWith(prefix)) return false;
  const supplied = authorization.slice(prefix.length); if (!supplied) return false;
  const a = Buffer.from(expected, "utf8"); const b = Buffer.from(supplied, "utf8");
  return a.length === b.length && timingSafeEqual(a, b);
}
async function run(request: NextRequest) {
  if (!isAuthorized(request)) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  let admin; try { admin = createAdminClient(); } catch { return NextResponse.json({ error: "Billing cron service is not configured." }, { status: 503 }); }
  try {
    const result = await processBillingCron(admin);
    return NextResponse.json({ success: result.errors === 0, ...result }, { status: result.errors > 0 ? 503 : 200, headers: { "Cache-Control": "no-store" } });
  } catch (error) {
    if (isBillingMigrationPendingError(error)) return NextResponse.json({ success: false, migration_pending: true, error: "Billing tables are not installed yet." }, { status: 503 });
    console.error("Billing cron failed:", error);
    return NextResponse.json({ error: "Billing cron failed." }, { status: 503 });
  }
}
export async function GET(request: NextRequest) { return run(request); }
export async function POST(request: NextRequest) { return run(request); }
