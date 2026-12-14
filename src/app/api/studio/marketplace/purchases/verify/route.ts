import { NextResponse } from "next/server";
import { sessionUser, adminOrResponse, marketplaceErrorResponse, parseBody, unauthorized } from "../../_shared";
import { verifyMarketplacePurchase } from "@/lib/marketplace/service";
import { configuredProviderName } from "@/lib/billing/providers";
import { getMembership } from "@/lib/workspaces/access";
export async function POST(request: Request) {
  const user = await sessionUser(); if (!user) return unauthorized();
  const a = adminOrResponse(); if ("response" in a) return a.response;
  const body = await parseBody(request); if (!body) return NextResponse.json({ error: "Request body must be valid JSON." }, { status: 400 });
  const reference = typeof body.reference === "string" ? body.reference.trim() : (typeof body.tx_ref === "string" ? body.tx_ref.trim() : "");
  if (!reference || reference.length > 200 || !reference.startsWith("mp_")) return NextResponse.json({ error: "reference (mp_...) is required." }, { status: 400 });
  const providerName = configuredProviderName(); if (!providerName) return NextResponse.json({ error: "No payment provider is configured." }, { status: 503 });
  try {
    const { data: purchase } = await a.admin.from("marketplace_purchases").select("user_id, workspace_id, provider").eq("provider_reference", reference).maybeSingle();
    if (!purchase) return NextResponse.json({ error: "Purchase not found." }, { status: 404 });
    if (purchase.workspace_id) {
      if (String(purchase.user_id) !== user.id) {
        const m = await getMembership(a.admin, String(purchase.workspace_id), user.id);
        if (!m || !["owner", "admin", "editor"].includes(m.role)) return NextResponse.json({ error: "This purchase belongs to another account/workspace." }, { status: 403 });
      }
    } else if (String(purchase.user_id) !== user.id) return NextResponse.json({ error: "This purchase belongs to another account." }, { status: 403 });
    const result = await verifyMarketplacePurchase(a.admin, { providerName: (purchase.provider as any) || providerName, reference, actorId: user.id, actorKind: "user" });
    return NextResponse.json({ purchase: { id: result.purchase.id, status: result.purchase.status, amount_minor: result.purchase.amount_minor, currency: result.purchase.currency }, already_applied: result.alreadyApplied }, { headers: { "Cache-Control": "no-store" } });
  } catch (e) { return marketplaceErrorResponse(e); }
}
