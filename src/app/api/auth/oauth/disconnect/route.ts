import { NextResponse } from "next/server";
import { OAuthService } from "@/lib/oauth/service";
import { supabaseServerClient } from "@/lib/supabase/server"; // Adjust based on your actual Supabase server utility path

export async function POST(request: Request) {
  try {
    const supabase = supabaseServerClient();
    
    // Authenticate the active user session session context
    const {
      data: { user },
      error: authError,
    } = await supabase.auth.getUser();

    if (authError || !user) {
      return NextResponse.json(
        { error: "Unauthorized pipeline access request" },
        { status: 401 }
      ) as any;
    }

    // Parse payload configurations
    const body = await request.json();
    const { provider } = body;

    if (!provider) {
      return NextResponse.json(
        { error: "Missing required provider tracking target parameter" },
        { status: 400 }
      ) as any;
    }

    // Extract integration credentials from database mapping layer
    const { data: integration, error: dbError } = await supabase
      .from("user_integrations")
      .select("access_token, refresh_token")
      .eq("user_id", user.id)
      .eq("provider", provider.toLowerCase())
      .single();

    if (dbError || !integration) {
      return NextResponse.json(
        { error: "No active integration telemetry maps found for this provider" },
        { status: 404 }
      ) as any;
    }

    try {
      // Type-cast service access explicitly to bypass module resolution mismatches
      const serviceLayer = OAuthService as any;
      
      if (typeof serviceLayer.revokeToken === "function") {
        await serviceLayer.revokeToken({
          provider: provider.toLowerCase(),
          accessToken: integration.access_token,
          refreshToken: integration.refresh_token,
        });
      }
    } catch (revocationError) {
      // Log connection error but do not block record cleanup sequence
      console.error(`OAuth out-of-band remote revocation warning:`, revocationError);
    }

    // Clear integration data states out of your database records
    const { error: deleteError } = await supabase
      .from("user_integrations")
      .delete()
      .eq("user_id", user.id)
      .eq("provider", provider.toLowerCase());

    if (deleteError) {
      throw deleteError;
    }

    return NextResponse.json({
      success: true,
      message: `Successfully disconnected tracking channel hooks for: ${provider}`,
    });
  } catch (globalError: any) {
    console.error(`Disconnect route failure:`, globalError);
    return NextResponse.json(
      { error: "Internal execution loop disruption", details: globalError.message },
      { status: 500 }
    ) as any;
  }
}
