import { NextResponse } from "next/server";
import { createAdminClient } from "@/lib/supabase/admin";
import { BillingError, processProviderWebhook } from "@/lib/billing/service";
import type { BillingProviderName } from "@/lib/billing/providers";
export const runtime = "nodejs";
export const dynamic = "force-dynamic";
export async function POST(request: Request, { params }: { params: Promise<{ provider: string }> }) {
  const { provider } = await params;
  if (provider !== "paystack" && provider !== "flutterwave") return NextResponse.json({ error: "Unsupported provider." }, { status: 404 });
  const rawBody = await request.text();
  let admin; try { admin = createAdminClient(); } catch { return NextResponse.json({ error: "Billing webhook service is not configured." }, { status: 503 }); }
  try {
    const result = await processProviderWebhook(admin, provider as BillingProviderName, rawBody, request.headers);
    return NextResponse.json({ received: true, duplicate: result.duplicate, event_type: result.eventType }, { headers: { "Cache-Control": "no-store" } });
  } catch (error) {
    if (error instanceof BillingError) return NextResponse.json({ error: error.message }, { status: error.status });
    console.error("Billing webhook failed:", error);
    return NextResponse.json({ error: "Webhook processing failed." }, { status: 500 });
  }
}
