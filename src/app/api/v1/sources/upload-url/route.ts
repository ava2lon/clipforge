import { NextResponse } from "next/server";

import { authenticateDeveloperRequest, requireProjectRole, resolveDeveloperProject, respond, v1Error, v1Json } from "@/lib/developer/auth";
import { isUuid } from "@/lib/developer/policy";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const SOURCE_BUCKET = "source-ingestion-buffers";
const ALLOWED_EXTENSIONS = new Set(["mp4", "mov", "mkv", "webm"]);

/** Create a signed upload URL for a project source video (50 MB storage cap applies at job persistence). */
export async function POST(request: Request) {
  const authn = await authenticateDeveloperRequest(request);
  if ("response" in authn) return authn.response;
  const ctx = authn.ctx;
  try {
    const body: any = await request.json().catch(() => null);
    if (!isUuid(body?.project_id)) return respond(ctx, request, v1Error(ctx, "validation_error", "project_id (UUID) is required.", 422), "/api/v1/sources/upload-url");
    const filename = typeof body?.filename === "string" ? body.filename : "";
    const extension = filename.split(".").pop()?.toLowerCase().replace(/[^a-z0-9]/g, "");
    if (!extension || !ALLOWED_EXTENSIONS.has(extension)) {
      return respond(ctx, request, v1Error(ctx, "validation_error", "filename must end in .mp4, .mov, .mkv, or .webm.", 422), "/api/v1/sources/upload-url");
    }
    const resolved = await resolveDeveloperProject(ctx, body.project_id);
    if ("response" in resolved) return respond(ctx, request, resolved.response, "/api/v1/sources/upload-url");
    if (!requireProjectRole(resolved.access, "editor")) return respond(ctx, request, v1Error(ctx, "forbidden", "Editor access is required to upload sources.", 403), "/api/v1/sources/upload-url");
    const storagePath = `${ctx.userId}/${body.project_id}/${crypto.randomUUID()}.${extension}`;
    const { data: upload, error } = await ctx.admin.storage.from(SOURCE_BUCKET).createSignedUploadUrl(storagePath);
    if (error || !upload?.token) return respond(ctx, request, v1Error(ctx, "upstream_unavailable", "Could not create a secure upload URL.", 503), "/api/v1/sources/upload-url");
    return respond(ctx, request, v1Json(ctx, { data: { project_id: body.project_id, storage_path: storagePath, upload_url: upload.signedUrl, token: upload.token, bucket: SOURCE_BUCKET, next_step: "PUT the file bytes to upload_url, then POST /api/v1/jobs with this storage_path." } }, 201), "/api/v1/sources/upload-url");
  } catch {
    return respond(ctx, request, v1Error(ctx, "internal_error", "Unexpected error creating upload URL.", 500), "/api/v1/sources/upload-url");
  }
}
