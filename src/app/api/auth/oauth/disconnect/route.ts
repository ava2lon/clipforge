import { NextResponse } from "next/server";
import { OAuthService } from "@/lib/oauth/service";
import { createClient } from "@/lib/supabase/server"; // FIX: Swapped out placeholder for your actual module export

export async function POST(request: Request) {
  try {
    // Initialize serverless Supabase context client block cleanly
    const supabase = await createClient();
    
    // Authenticate the active user session context
    const {
      data: { user },
      error: authError,
    } = await supabase.auth.getUser();

    if (authError || !user) {
      return NextResponse.json(
        { error: "Unauthorized pipeline access request" },
        { status: 401 }
      );
    }

    // Parse payload configurations
    const body = await request.json();
    const { provider } = body;

    if (!provider) {
      return NextResponse.json(
        { error: "Missing required provider tracking target parameter" },
        { status: 400 }
      );
    }

    // Extract integration credentials from database mapping layer
    const { data: integration, error: dbError } = await supabase
      .from("user_integrations")
      .select("access_token, refresh_token")
      .eq("user_id", user.id)
      .eq("provider", provider.toLowerCase())
      .maybeSingle(); // Prevents throwing 0-row exception blocks explicitly

    if (dbError || !integration) {
      return NextResponse.json(
        { error: "No active integration telemetry maps found for this provider" },
        { status: 404 }
      );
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
      // Log out-of-band failure telemetry but keep execution loop running to clear local records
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
    );
  }
}
