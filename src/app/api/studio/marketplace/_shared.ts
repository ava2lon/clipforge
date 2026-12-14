import { NextResponse } from "next/server";
import { createClient } from "@/lib/supabase/server";
import { createAdminClient } from "@/lib/supabase/admin";
import { MarketplaceError, isMarketplaceMigrationPendingError, isMarketplaceAdminEmail } from "@/lib/marketplace/service";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function sessionUser() {
  const supabase = await createClient();
  const { data: { user }, error } = await supabase.auth.getUser();
  if (error || !user) return null;
  return user;
}
export function adminOrResponse() {
  try { return { admin: createAdminClient() }; } catch { return { response: NextResponse.json({ error: "Marketplace service is not configured." }, { status: 503 }) }; }
}
export function marketplaceErrorResponse(error: unknown) {
  if (error instanceof MarketplaceError) return NextResponse.json({ error: error.message, code: "marketplace_error" }, { status: error.status });
  if (isMarketplaceMigrationPendingError(error)) return NextResponse.json({ error: "Marketplace tables are not installed yet. Apply supabase/migrations/marketplace_phase14.sql.", code: "migration_pending", migrationPending: true }, { status: 503 });
  console.error("Marketplace route failed:", error);
  return NextResponse.json({ error: "Marketplace operation failed." }, { status: 500 });
}
export async function parseBody(request: Request): Promise<Record<string, any> | null> {
  try { const b = await request.json(); return b && typeof b === "object" ? b : null; } catch { return null; }
}
export function queryParam(request: Request, name: string): string | null {
  try { return new URL(request.url).searchParams.get(name); } catch { return null; }
}
export function requireAdminUser(user: { email?: string | null } | null) {
  if (!user) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  if (!isMarketplaceAdminEmail(user.email ?? null)) return NextResponse.json({ error: "Marketplace administration is restricted to configured administrators." }, { status: 403 });
  return null;
}
export function unauthorized() { return NextResponse.json({ error: "Unauthorized" }, { status: 401 }); }
