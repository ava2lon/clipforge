import { NextRequest, NextResponse } from "next/server";
import { createClient } from "@supabase/supabase-js";
import { cookies } from "next/headers";

type RouteParams = {
  params: Promise<{ id: string }>;
};

export async function GET(request: NextRequest, { params }: RouteParams) {
  try {
    const { id: clipId } = await params;
    const cookieStore = await cookies();

    // 1. Parameter Boundary Guard
    if (!clipId) {
      return NextResponse.json(
        { error: "Bad Request", message: "Dynamic segment parameter 'id' is required." },
        { status: 400 }
      );
    }

    // 2. Instantiate Authenticated Administrative Supabase Storage Link
    const supabase = createClient(
      process.env.NEXT_PUBLIC_SUPABASE_URL!,
      process.env.SUPABASE_SERVICE_ROLE_KEY!, // Safe service-role bypass to generate signed tokens out-of-band
      {
        auth: {
          persistSession: false,
          autoRefreshToken: false,
        },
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

    // 3. Database Isolation Audit: Confirm asset ownership constraints
    const { data: clip, error: dbError } = await supabase
      .from("clips")
      .select("id, storage_path, status")
      .eq("id", clipId)
      .eq("user_id", user.id) // Ensures data isolation across workspace accounts
      .single();

    if (dbError || !clip) {
      return NextResponse.json(
        { error: "Not Found", message: "The requested clip instance could not be located under your active profile." },
        { status: 404 }
      );
    }

    // Validate that the background rendering cluster has actually finished processing the asset
    if (clip.status !== "completed" || !clip.storage_path) {
      return NextResponse.json(
        { 
          error: "Unprocessable Entity", 
          message: `The asset status is currently '${clip.status}'. Secure export tokens can only be generated for completed renders.` 
        },
        { status: 422 }
      );
    }

    // 4. Cryptographically Sign the Cloud Storage Path Object via Supabase Storage Engines
    // Generates a temporal, signed read block link that enforces actual expiry at the storage provider layer
    const EXPIRES_IN_SECONDS = 900; // 15-minute token lifecycle boundary
    
    const { data: signedAsset, error: storageError } = await supabase.storage
      .from("rendered-clips") // Targeted private video infrastructure bucket
      .createSignedUrl(clip.storage_path, EXPIRES_IN_SECONDS);

    if (storageError || !signedAsset?.signedUrl) {
      console.error("Cloud Storage signature assignment failure:", storageError);
      return NextResponse.json(
        { error: "Internal Server Error", message: "Failed to generate a secure export link from storage cells." },
        { status: 500 }
      );
    }

    // 5. Return Signed Structural Metadata Payload Map
    return NextResponse.json(
      {
        success: true,
        clipId: clip.id,
        url: signedAsset.signedUrl, // Temporary URL carrying HMAC cryptographic hash parameters
        expiresInSeconds: EXPIRES_IN_SECONDS,
        expiresAt: new Date(Date.now() + EXPIRES_IN_SECONDS * 1000).toISOString()
      },
      {
        status: 200,
        headers: {
          "Cache-Control": "private, no-store, max-age=0, must-revalidate",
          "Pragma": "no-cache"
        }
      }
    );

  } catch (error) {
    console.error("Critical Failure in Dynamic Export Node Loop:", error);
    return NextResponse.json(
      {
        error: "Internal Server Error",
        message: error instanceof Error ? error.message : "An unhandled error blocked secure asset serialization.",
      },
      { status: 500 }
    );
  }
}
