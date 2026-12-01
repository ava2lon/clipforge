import { NextResponse } from "next/server";
import { createClient } from "@/lib/supabase/server";

const PROVIDERS = new Set(["tiktok", "youtube", "instagram", "facebook"]);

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

  if (typeof provider !== "string" || !PROVIDERS.has(provider.toLowerCase())) {
    return NextResponse.json(
      { error: "Unsupported provider", message: "Choose TikTok, YouTube, Instagram, or Facebook." },
      { status: 422, headers: { "Cache-Control": "no-store" } },
    );
  }

  // Deliberately fail closed until provider-specific authorization, callback,
  // encrypted token storage, and token lifecycle handling are implemented.
  return NextResponse.json(
    {
      error: "Publishing integration unavailable",
      message: "Provider authorization is not enabled yet. No OAuth state or token was created.",
    },
    { status: 503, headers: { "Cache-Control": "no-store" } },
  );
}
