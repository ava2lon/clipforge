import { NextRequest, NextResponse } from "next/server";
import { createClient } from "@supabase/supabase-js";
import { cookies } from "next/headers";

// Standardized list of supported system integrations
type TargetProvider = "tiktok" | "youtube" | "instagram" | "facebook";

interface IntegrationStatus {
  isConnected: boolean;
  connectedSince: string | null;
  username: string | null;
  expiresInSeconds: number | null;
  isExpired: boolean;
}

type StatusResponseMap = Record<TargetProvider, IntegrationStatus>;

// Explicit baseline fallback object map to provide uniform payload density
const buildDefaultStatusMap = (): StatusResponseMap => ({
  tiktok: { isConnected: false, connectedSince: null, username: null, expiresInSeconds: null, isExpired: false },
  youtube: { isConnected: false, connectedSince: null, username: null, expiresInSeconds: null, isExpired: false },
  instagram: { isConnected: false, connectedSince: null, username: null, expiresInSeconds: null, isExpired: false },
  facebook: { isConnected: false, connectedSince: null, username: null, expiresInSeconds: null, isExpired: false },
});

export async function GET(request: NextRequest) {
  try {
    const cookieStore = await cookies();
    
    // Explicitly configure your admin client instance to bypass Row Level Security constraints securely
    const supabase = createClient(
      process.env.NEXT_PUBLIC_SUPABASE_URL!,
      process.env.SUPABASE_SERVICE_ROLE_KEY!,
      {
        auth: {
          persistSession: false,
          autoRefreshToken: false,
        }
      }
    );

    // Extract authorization context from cookies
    const token = cookieStore.get("sb-access-token")?.value;
    if (!token) {
      return NextResponse.json(
        { error: "Unauthorized", message: "Missing or expired authorization credentials." },
        { status: 401 }
      );
    }

    // Resolve token context down to a unique user id
    const { data: { user }, error: authError } = await supabase.auth.getUser(token);
    if (authError || !user?.id) {
      return NextResponse.json(
        { error: "Unauthorized", message: "User session verification failed." },
        { status: 401 }
      );
    }

    // Isolate query criteria to specifically map only the required descriptive indicators
    const { data: integrations, error: dbError } = await supabase
      .from("oauth_integrations")
      .select("provider, provider_username, created_at, token_expires_at")
      .eq("user_id", user.id);

    if (dbError) {
      console.error("Database connection failure during status mapping loop:", dbError);
      return NextResponse.json(
        { error: "Internal Server Error", message: "Failed to extract credential tracking definitions from store." },
        { status: 500 }
      );
    }

    // Hydrate the status map baseline against current active storage records
    const statusMap = buildDefaultStatusMap();
    const currentTimeMs = Date.now();

    if (integrations) {
      for (const item of integrations) {
        const providerKey = item.provider.toLowerCase() as TargetProvider;
        
        // Skip validation check if the provider found in database isn't supported inside the system map
        if (!statusMap[providerKey]) continue;

        let calculatedExpiry = null;
        let tokenHasExpired = false;

        if (item.token_expires_at) {
          const expirationTimeMs = new Date(item.token_expires_at).getTime();
          calculatedExpiry = Math.floor((expirationTimeMs - currentTimeMs) / 1000);
          
          if (calculatedExpiry <= 0) {
            calculatedExpiry = 0;
            tokenHasExpired = true;
          }
        }

        statusMap[providerKey] = {
          isConnected: true,
          connectedSince: item.created_at,
          username: item.provider_username || "Authorized Node Link",
          expiresInSeconds: calculatedExpiry,
          isExpired: tokenHasExpired
        };
      }
    }

    return NextResponse.json(
      { 
        success: true, 
        integrations: statusMap 
      },
      { 
        status: 200,
        headers: {
          "Cache-Control": "no-store, no-cache, must-revalidate, proxy-revalidate",
          "Pragma": "no-cache"
        }
      }
    );

  } catch (error) {
    console.error("Critical OAuth Status Pipeline Interruption:", error);
    return NextResponse.json(
      {
        error: "Internal Server Error",
        message: error instanceof Error ? error.message : "An unexpected block broken during credential audit tracks.",
      },
      { status: 500 }
    );
  }
}
