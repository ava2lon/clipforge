import { NextResponse } from "next/server";
import { createClient } from "@/lib/supabase/server";

export async function POST() {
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

  // Do not claim to revoke or delete provider credentials until the
  // provider-specific revocation and server-side token store are available.
  return NextResponse.json(
    {
      error: "Publishing integration unavailable",
      message: "Provider disconnection is not enabled yet. No connection record was changed.",
    },
    { status: 503, headers: { "Cache-Control": "no-store" } },
  );
}
