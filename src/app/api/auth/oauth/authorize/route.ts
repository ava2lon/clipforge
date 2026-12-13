import { NextResponse } from "next/server";
import { createClient } from "@/lib/supabase/server";
import { getPublishingProvider, ProviderNotConfiguredError } from "@/lib/publishing/providers";
import { createPublishingOAuthState } from "@/lib/publishing/oauth-state";
import { PUBLISHING_PROVIDERS, type PublishingProvider } from "@/lib/publishing/types";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

function callbackBaseUrl(request: Request): string {
  const override = process.env.PUBLISHING_CALLBACK_BASE_URL;
  if (override) return override.replace(/\/$/, "");
  return new URL(request.url).origin;
}

export async function POST(request: Request) {
  const supabase = await createClient();
  const {
    data: { user },
    error,
  } = await supabase.auth.getUser();

  if (error || !user) {
    return NextResponse.json(
      { error: "Unauthorized", message: "Sign in before connecting a publishing provider." },
      { status: 401, headers: { "Cache-Control": "no-store" } },
    );
  }

  let provider: unknown;
  try {
    const body: unknown = await request.json();
    provider = body && typeof body === "object" && "provider" in body
      ? (body as { provider?: unknown }).provider
      : undefined;
  } catch {
    return NextResponse.json(
      { error: "Bad Request", message: "A valid JSON provider request is required." },
      { status: 400, headers: { "Cache-Control": "no-store" } },
    );
  }

  if (typeof provider !== "string" || !(PUBLISHING_PROVIDERS as readonly string[]).includes(provider.toLowerCase())) {
    return NextResponse.json(
      { error: "Unsupported provider", message: "Choose TikTok, YouTube, Instagram, or Facebook." },
      { status: 422, headers: { "Cache-Control": "no-store" } },
    );
  }
  const providerId = provider.toLowerCase() as PublishingProvider;
  const client = getPublishingProvider(providerId);
  const caps = client.capabilities();
  if (!caps.oauthConfigured) {
    return NextResponse.json(
      {
        error: "Publishing integration unavailable",
        message: caps.unavailableReason ?? `${providerId} OAuth is not configured on this deployment. No OAuth state or token was created.`,
      },
      { status: 503, headers: { "Cache-Control": "no-store" } },
    );
  }

  try {
    const state = createPublishingOAuthState(user.id, providerId);
    const redirectUri = `${callbackBaseUrl(request)}/api/auth/callback/${providerId}`;
    const url = client.authorizationUrl(state, redirectUri);
    return NextResponse.json({ url }, { headers: { "Cache-Control": "no-store" } });
  } catch (cause) {
    if (cause instanceof ProviderNotConfiguredError) {
      return NextResponse.json(
        { error: "Publishing integration unavailable", message: cause.message },
        { status: 503, headers: { "Cache-Control": "no-store" } },
      );
    }
    return NextResponse.json(
      { error: "Authorization unavailable", message: "Could not start provider authorization." },
      { status: 500, headers: { "Cache-Control": "no-store" } },
    );
  }
}
