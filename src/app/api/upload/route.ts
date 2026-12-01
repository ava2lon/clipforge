import { NextRequest, NextResponse } from "next/server";
import { createClient } from "@/lib/supabase/server";

export const runtime = "nodejs";

interface IngestionInitPayload {
  fileName: string;
  fileSize: number;
  mimeType: string;
  projectId: string;
  assetType?: "source" | "broll";
}

const SOURCE_BUCKET = "source-ingestion-buffers";
const MAX_BYTE_CEILING = 50_000_000;
const ALLOWED_MIME_TYPES = new Set([
  "video/mp4",
  "video/quicktime",
  "video/x-matroska",
  "video/webm",
]);

export async function POST(request: NextRequest) {
  try {
    const supabase = await createClient();
    const { data: { user }, error: authError } = await supabase.auth.getUser();

    if (authError || !user) {
      return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
    }

    let body: Partial<IngestionInitPayload>;
    try {
      body = await request.json();
    } catch {
      return NextResponse.json({ error: "Request body must be valid JSON." }, { status: 400 });
    }

    const { fileName, fileSize, mimeType, projectId } = body;
    const assetType = body.assetType || "source";
    if (assetType !== "source" && assetType !== "broll") return NextResponse.json({ error: "assetType must be source or broll." }, { status: 400 });
    if (!fileName || !fileSize || !mimeType || !projectId) {
      return NextResponse.json(
        { error: "fileName, fileSize, mimeType, and projectId are required." },
        { status: 400 }
      );
    }

    if (!ALLOWED_MIME_TYPES.has(mimeType.toLowerCase())) {
      return NextResponse.json({ error: "Only MP4, MOV, MKV, and WebM videos are accepted." }, { status: 415 });
    }

    if (!Number.isFinite(fileSize) || fileSize <= 0 || fileSize > MAX_BYTE_CEILING) {
      return NextResponse.json({ error: "Video must be larger than 0 bytes and no larger than 50MB on the current storage configuration." }, { status: 413 });
    }

    const { data: project, error: projectError } = await supabase
      .from("projects")
      .select("id")
      .eq("id", projectId)
      .eq("user_id", user.id)
      .maybeSingle();

    if (projectError || !project) {
      return NextResponse.json({ error: "Project not found or access denied." }, { status: 404 });
    }

    const extension = fileName.split(".").pop()?.toLowerCase().replace(/[^a-z0-9]/g, "");
    const allowedExtensions = new Set(["mp4", "mov", "mkv", "webm"]);
    if (!extension || !allowedExtensions.has(extension)) {
      return NextResponse.json({ error: "File extension does not match a supported video type." }, { status: 415 });
    }

    const storagePath = assetType === "broll"
      ? `${user.id}/${projectId}/broll/${crypto.randomUUID()}.${extension}`
      : `${user.id}/${projectId}/${crypto.randomUUID()}.${extension}`;
    const { data: upload, error: storageError } = await supabase.storage
      .from(SOURCE_BUCKET)
      .createSignedUploadUrl(storagePath);

    if (storageError || !upload?.token) {
      console.error("Could not create signed video upload:", storageError);
      return NextResponse.json({ error: "Could not create a secure upload URL." }, { status: 500 });
    }

    return NextResponse.json({
      success: true,
      storagePath,
      uploadToken: upload.token,
      bucket: SOURCE_BUCKET,
      expiresInSeconds: 7200,
      expectedSize: fileSize,
    }, { headers: { "Cache-Control": "no-store" } });
  } catch (error) {
    console.error("Upload initialization failed:", error);
    return NextResponse.json(
      { error: error instanceof Error ? error.message : "Upload initialization failed." },
      { status: 500 }
    );
  }
}
