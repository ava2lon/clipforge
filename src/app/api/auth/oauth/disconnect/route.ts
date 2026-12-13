import { NextResponse } from "next/server";
import { createClient } from "@/lib/supabase/server";
import { createAdminClient } from "@/lib/supabase/admin";
import { getPublishingProvider } from "@/lib/publishing/providers";
import { PUBLISHING_PROVIDERS, type PublishingProvider } from "@/lib/publishing/types";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function POST(request: Request) {
  const supabase = await createClient();
  const {
    data: { user },
    error,
  } = await supabase.auth.getUser();

  if (error || !user) {
    return NextResponse.json(
      { error: "Unauthorized", message: "Sign in to manage publishing connections." },
      { status: 401, headers: { "Cache-Control": "no-store" } },
    );
  }

  let providerId: PublishingProvider | null = null;
  try {
    const body: unknown = await request.json().catch(() => ({}));
    const raw = body && typeof body === "object" && "provider" in body ? String((body as any).provider).toLowerCase() : "";
    if ((PUBLISHING_PROVIDERS as readonly string[]).includes(raw)) providerId = raw as PublishingProvider;
  } catch {
    providerId = null;
  }
  if (!providerId) {
    return NextResponse.json(
      { error: "Unsupported provider", message: "Specify a publishing provider to disconnect." },
      { status: 422, headers: { "Cache-Control": "no-store" } },
    );
  }

  const admin = createAdminClient();
  const { data: connection } = await admin
    .from("oauth_integrations")
    .select("access_token")
    .eq("user_id", user.id)
    .eq("provider", providerId)
    .maybeSingle();

  // Best-effort provider-side revocation where supported; the local row is
  // always removed so the credential can no longer be used by ClipForge.
  if (connection?.access_token) {
    try {
      await getPublishingProvider(providerId).revokeToken?.(String(connection.access_token));
    } catch {
      /* local removal below is authoritative */
    }
  }
  const { error: deleteError } = await admin
    .from("oauth_integrations")
    .delete()
    .eq("user_id", user.id)
    .eq("provider", providerId);
  if (deleteError) {
    return NextResponse.json(
      { error: "Disconnection failed", message: "The connection record could not be removed." },
      { status: 500, headers: { "Cache-Control": "no-store" } },
    );
  }
  return NextResponse.json({ ok: true, provider: providerId }, { headers: { "Cache-Control": "no-store" } });
}
