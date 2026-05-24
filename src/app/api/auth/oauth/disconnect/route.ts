import { NextRequest, NextResponse } from "next/server";
import { createClient } from "@supabase/supabase-js";
import { OAuthService } from "@/lib/oauth/service";
import { cookies } from "next/headers";

interface DisconnectRequestBody {
  provider: "tiktok" | "youtube" | "instagram" | "facebook";
}

export async function POST(request: NextRequest) {
  try {
    const body = (await request.json()) as DisconnectRequestBody;
    const { provider } = body;

    // 1. Parameter Boundary Guard
    if (!provider) {
      return NextResponse.json(
        { error: "Bad Request", message: "The 'provider' parameter is strictly required." },
        { status: 400 }
      );
    }

    // 2. Extract and Bind User Context via Request Cookies securely
    const cookieStore = await cookies();
    
    // Instantiate a scoped Supabase client to parse the request context
    const supabase = createClient(
      process.env.NEXT_PUBLIC_SUPABASE_URL!,
      process.env.SUPABASE_SERVICE_ROLE_KEY!, // Admin role bypass to alter row arrays safely
      {
        auth: {
          persistSession: false,
          autoRefreshToken: false,
        }
      }
    );

    // Retrieve the auth token from the standardized cookie payload mapping
    const token = cookieStore.get("sb-access-token")?.value;
    if (!token) {
      return NextResponse.json(
        { error: "Unauthorized", message: "Missing or expired authorization credentials." },
        { status: 401 }
      );
    }

    // Resolve token down to a valid User ID profile reference
    const { data: { user }, error: authError } = await supabase.auth.getUser(token);
    if (authError || !user?.id) {
      return NextResponse.json(
        { error: "Unauthorized", message: "User context verification failed." },
        { status: 401 }
      );
    }

    // 3. Retrieve Token from Secure Table Storage to execute OAuth Revocation
    const { data: integration, error: fetchError } = await supabase
      .from("oauth_integrations")
      .select("access_token, refresh_token")
      .eq("user_id", user.id)
      .eq("provider", provider.toLowerCase())
      .single();

    if (fetchError || !integration) {
      return NextResponse.json(
        { error: "Not Found", message: `No active credentials found for the specified provider: ${provider}` },
        { status: 404 }
      );
    }

    // 4. Remote OAuth 2.0 Provider Token Revocation Handshake
    try {
      // Passes tokens downstream to execute structural HTTP POST revocations against provider endpoints
      await OAuthService.revokeToken({
        provider: provider.toLowerCase(),
        accessToken: integration.access_token,
        refreshToken: integration.refresh_token
      });
    } catch (revocationError) {
      // Log the exception but let the execution thread continue; we must still wipe internal storage 
      // if the external token was already invalidated out-of-band.
      console.warn(`OAuth2 provider remote revocation payload dropped for ${provider}:`, revocationError);
    }

    // 5. Destructive Database Hard Clean
    const { error: dbError } = await supabase
      .from("oauth_integrations")
      .delete() // Complete erasure to optimize sensitive data footprint at rest
      .eq("user_id", user.id)
      .eq("provider", provider.toLowerCase());

    if (dbError) {
      console.error("Database connection failure during token destruction:", dbError);
      return NextResponse.json(
        { error: "Internal Server Error", message: "Failed to purge database credentials target block." },
        { status: 500 }
      );
    }

    return NextResponse.json(
      {
        success: true,
        message: `Successfully disconnected, revoked, and purged all ${provider} integration credentials mapping profiles.`,
      },
      { status: 200 }
    );

  } catch (error) {
    console.error("Critical OAuth Disconnection Failure Node:", error);
    return NextResponse.json(
      {
        error: "Internal Server Error",
        message: error instanceof Error ? error.message : "An unexpected failure halted the session disconnect pipeline.",
      },
      { status: 500 }
    );
  }
}
