import { NextResponse } from "next/server";
import { createClient } from "@/lib/supabase/server";

const PROVIDERS = ["tiktok", "youtube", "instagram", "facebook"] as const;
type Provider = (typeof PROVIDERS)[number];

type IntegrationStatus = {
  isConnected: boolean;
  connectedSince: string | null;
  username: string | null;
  expiresInSeconds: number | null;
  isExpired: boolean;
};

function emptyStatus(): Record<Provider, IntegrationStatus> {
  return Object.fromEntries(
    PROVIDERS.map((provider) => [
      provider,
      {
        isConnected: false,
        connectedSince: null,
        username: null,
        expiresInSeconds: null,
        isExpired: false,
      },
    ]),
  ) as Record<Provider, IntegrationStatus>;
}

export async function GET() {
  try {
    const supabase = await createClient();
    const {
      data: { user },
      error: authError,
    } = await supabase.auth.getUser();

    if (authError || !user) {
      return NextResponse.json(
        { error: "Unauthorized", message: "Sign in to view publishing connections." },
        { status: 401, headers: { "Cache-Control": "no-store" } },
      );
    }

    const { data, error } = await supabase
      .from("oauth_integrations")
      .select("provider, provider_username, connected_at, token_expires_at, is_active")
      .eq("user_id", user.id)
      .eq("is_active", true);

    if (error) {
      console.error("Publishing connection status query failed:", error);
      return NextResponse.json(
        {
          error: "Publishing status unavailable",
          message: "The publishing connection store is not available. No connection state has been assumed.",
        },
        { status: 503, headers: { "Cache-Control": "no-store" } },
      );
    }

    const integrations = emptyStatus();
    const now = Date.now();

    for (const row of data ?? []) {
      if (!PROVIDERS.includes(row.provider as Provider)) continue;
      const provider = row.provider as Provider;
      const expiry = row.token_expires_at
        ? new Date(row.token_expires_at).getTime()
        : null;
      const expiresInSeconds = expiry === null
        ? null
        : Math.max(0, Math.floor((expiry - now) / 1000));

      integrations[provider] = {
        isConnected: true,
        connectedSince: row.connected_at,
        username: row.provider_username,
        expiresInSeconds,
        isExpired: expiresInSeconds !== null && expiresInSeconds <= 0,
      };
    }

    return NextResponse.json(
      { success: true, integrations },
      { headers: { "Cache-Control": "no-store, max-age=0" } },
    );
  } catch (error) {
    console.error("Publishing status route failed:", error);
    return NextResponse.json(
      { error: "Internal Server Error", message: "Could not verify publishing connections." },
      { status: 500, headers: { "Cache-Control": "no-store" } },
    );
  }
}
