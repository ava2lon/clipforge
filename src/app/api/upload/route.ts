import { NextRequest, NextResponse } from "next/server";
import { createClient } from "@supabase/supabase-js";
import { cookies } from "next/headers";

// Input boundary parameter verification contract
interface IngestionInitPayload {
  fileName: string;
  fileSize: number;
  mimeType: string;
  projectId: string;
}

export async function POST(request: NextRequest) {
  try {
    const cookieStore = await cookies();
    const body = (await request.json()) as Partial<IngestionInitPayload>;
    const { fileName, fileSize, mimeType, projectId } = body;

    // 1. Strict Parameter Boundary Verification
    if (!fileName || !fileSize || !mimeType || !projectId) {
      return NextResponse.json(
        { 
          error: "Bad Request", 
          message: "Parameters 'fileName', 'fileSize', 'mimeType', and 'projectId' are strictly required." 
        },
        { status: 400 }
      );
    }

    // Restrict uploads to valid video containers to prevent pipeline failures downstream
    const permissibleMimeTypes = ["video/mp4", "video/quicktime", "video/x-matroska", "video/webm"];
    if (!permissibleMimeTypes.includes(mimeType.toLowerCase())) {
      return NextResponse.json(
        { 
          error: "Unsupported Media Type", 
          message: `The specified MIME form '${mimeType}' is blocked. The pipeline only accepts raw MP4, MOV, MKV, or WEBM containers.` 
        },
        { status: 415 }
      );
    }

    // Enforce an absolute file limit guard (e.g., 2GB maximum boundary footprint)
    const MAX_BYTE_CEILING = 2 * 1024 * 1024 * 1024;
    if (fileSize > MAX_BYTE_CEILING) {
      return NextResponse.json(
        { error: "Payload Too Large", message: "Source media exceeds the maximum permissible limit of 2GB." },
        { status: 413 }
      );
    }

    // 2. Extract and Validate Authenticated User Identity Context
    const supabase = createClient(
      process.env.NEXT_PUBLIC_SUPABASE_URL!,
      process.env.SUPABASE_SERVICE_ROLE_KEY!, // Safe service-role bypass for transactional integrity checks
      { auth: { persistSession: false, autoRefreshToken: false } }
    );

    const token = cookieStore.get("sb-access-token")?.value;
    if (!token) {
      return NextResponse.json(
        { error: "Unauthorized", message: "Missing or expired authorization credentials." },
        { status: 401 }
      );
    }

    const { data: { user }, error: authError } = await supabase.auth.getUser(token);
    if (authError || !user?.id) {
      return NextResponse.json(
        { error: "Unauthorized", message: "User session verification failed." },
        { status: 401 }
      );
    }

    // 3. Confirm Tenant Data Isolation Constraints
    const { data: project, error: projectError } = await supabase
      .from("projects")
      .select("id, workspace_id")
      .eq("id", projectId)
      .eq("user_id", user.id)
      .single();

    if (projectError || !project) {
      return NextResponse.json(
        { error: "Not Found", message: "The specified project target matrix does not exist under your active profile." },
        { status: 404 }
      );
    }

    // 4. Generate a Unique Storage Target Path Structure
    const targetFileExtension = fileName.split(".").pop();
    const objectUuid = crypto.randomUUID();
    // Path: customer_id/project_id/asset_id.ext
    const secureStoragePath = `${user.id}/${projectId}/${objectUuid}.${targetFileExtension}`;

    // 5. Request a Cryptographically Signed Pre-Signed Ingestion URL from Cloud Storage Buckets
    const EXPIRES_IN_SECONDS = 600; // 10-minute slot allocation window
    
    const { data: uploadChannel, error: storageError } = await supabase.storage
      .from("source-ingestion-buffers") // Target private source video storage bucket
      .createSignedUploadUrl(secureStoragePath);

    if (storageError || !uploadChannel?.signedUrl) {
      console.error("Cloud Storage signature generation failure:", storageError);
      return NextResponse.json(
        { error: "Internal Server Error", message: "Failed to generate a secure client upload gate." },
        { status: 500 }
      );
    }

    // 6. Return Pre-Signed Access Target Configuration Map to Client Container
    return NextResponse.json(
      {
        success: true,
        uploadId: objectUuid,
        storagePath: secureStoragePath,
        uploadUrl: uploadChannel.signedUrl, // Client uses an HTTP PUT request to push directly to this link
        tokenExpiresInSeconds: EXPIRES_IN_SECONDS,
        meta: {
          targetExtension: targetFileExtension,
          expectedSize: fileSize
        }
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
    console.error("Critical Failure inside Ingestion Gateway Node:", error);
    return NextResponse.json(
      {
        error: "Internal Server Error",
        message: error instanceof Error ? error.message : "An unhandled exception blocked secure gateway preparation.",
      },
      { status: 500 }
    );
  }
}
