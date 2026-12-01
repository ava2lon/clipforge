import { NextRequest, NextResponse } from "next/server";
import { createClient } from "@/lib/supabase/server";
import { isValidSourceStoragePath, resolveUploadFinalizeDecision } from "@/lib/upload-storage-path";

export const runtime = "nodejs";

const SOURCE_BUCKET = "source-ingestion-buffers";

export async function POST(request: NextRequest) {
  const supabase = await createClient();
  const { data: { user }, error: authError } = await supabase.auth.getUser();

  if (authError || !user) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }

  let body: { projectId?: string; storagePath?: string };
  try {
    body = await request.json();
  } catch {
    return NextResponse.json({ error: "Request body must be valid JSON." }, { status: 400 });
  }

  const projectId = body.projectId?.trim() || "";
  const storagePath = body.storagePath?.trim() || "";

  if (!isValidSourceStoragePath(storagePath, user.id, projectId)) {
    return NextResponse.json({ error: "Invalid project ID or source storage path.", code: "INVALID_PATH" }, { status: 400 });
  }

  const { data: project, error: projectError } = await supabase
    .from("projects")
    .select("id, storage_path, status")
    .eq("id", projectId)
    .eq("user_id", user.id)
    .maybeSingle();

  if (projectError) {
    console.error("Could not inspect project before upload finalization.");
    return NextResponse.json({ error: "Project state is temporarily unavailable. Retry finalization.", code: "PROJECT_LOOKUP_FAILED" }, { status: 503 });
  }
  if (!project) {
    return NextResponse.json({ error: "Project not found or access denied." }, { status: 404 });
  }

  const decision = resolveUploadFinalizeDecision({
    currentStoragePath: project.storage_path,
    currentStatus: project.status,
    requestedStoragePath: storagePath,
  });

  if (decision === "already_attached") {
    return NextResponse.json(
      { success: true, projectId: project.id, storagePath: project.storage_path, idempotentReplay: true },
      { headers: { "Cache-Control": "no-store" } },
    );
  }

  if (decision === "project_busy") {
    return NextResponse.json(
      { error: "This project is already processing another source. Wait for that job to finish before replacing it.", code: "PROJECT_BUSY" },
      { status: 409, headers: { "Cache-Control": "no-store" } },
    );
  }

  // A successful signed-URL lookup proves the uploaded object exists without
  // exposing the temporary URL to the browser or persisting it.
  try {
    const { data: verifiedObject, error: verificationError } = await supabase.storage
      .from(SOURCE_BUCKET)
      .createSignedUrl(storagePath, 60);

    if (verificationError || !verifiedObject?.signedUrl) {
      console.error("Source object is not yet visible for finalization.");
      return NextResponse.json(
        { error: "The uploaded source is not yet available. Retry finalization.", code: "UPLOAD_NOT_VISIBLE", retryable: true },
        { status: 409, headers: { "Cache-Control": "no-store" } },
      );
    }
  } catch {
    console.error("Source object verification failed during finalization.");
    return NextResponse.json(
      { error: "Storage verification is temporarily unavailable. Retry finalization.", code: "UPLOAD_NOT_VISIBLE", retryable: true },
      { status: 503, headers: { "Cache-Control": "no-store" } },
    );
  }

  let updateQuery = supabase
    .from("projects")
    .update({ storage_path: storagePath, status: "queued" })
    .eq("id", projectId)
    .eq("user_id", user.id)
    .eq("status", project.status);

  updateQuery = project.storage_path === null
    ? updateQuery.is("storage_path", null)
    : updateQuery.eq("storage_path", project.storage_path);

  const { data: updatedProject, error: updateError } = await updateQuery
    .select("id, storage_path")
    .maybeSingle();

  if (updateError) {
    console.error("Could not attach the verified source to the project.");
    return NextResponse.json({ error: "Could not attach the uploaded source. Retry finalization.", code: "PROJECT_UPDATE_FAILED" }, { status: 503 });
  }

  if (!updatedProject) {
    return NextResponse.json(
      { error: "Project state changed during upload finalization. Refresh and retry.", code: "PROJECT_STATE_CHANGED" },
      { status: 409, headers: { "Cache-Control": "no-store" } },
    );
  }

  return NextResponse.json(
    { success: true, projectId: updatedProject.id, storagePath: updatedProject.storage_path },
    { headers: { "Cache-Control": "no-store" } },
  );
}
