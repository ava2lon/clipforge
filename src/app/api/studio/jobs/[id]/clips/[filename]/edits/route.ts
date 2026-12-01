import { NextRequest, NextResponse } from "next/server";
import { createClient } from "@/lib/supabase/server";
import { saveStudioClipEdit } from "@/services/ava2lon-studio";

export const runtime = "nodejs";
type RouteContext = { params: Promise<{ id: string; filename: string }> };

export async function POST(request: NextRequest, { params }: RouteContext) {
  const { id, filename } = await params;
  if (!/^[a-f0-9-]{36}$/.test(id) || !/^clip-\d{2}\.mp4$/.test(filename)) {
    return NextResponse.json({ error: "Invalid clip reference." }, { status: 400 });
  }
  const supabase = await createClient();
  const { data: { user }, error: authError } = await supabase.auth.getUser();
  if (authError || !user) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });

  const { data: job, error: jobError } = await supabase
    .from("jobs").select("id, project_id, worker_node_id").eq("id", id).maybeSingle();
  if (jobError || !job?.worker_node_id) return NextResponse.json({ error: "Clip not found." }, { status: 404 });

  const { data: project, error: projectError } = await supabase
    .from("projects").select("id").eq("id", job.project_id).eq("user_id", user.id).maybeSingle();
  if (projectError || !project) return NextResponse.json({ error: "Clip not found." }, { status: 404 });

  try {
    const settings = await request.json();
    if (!settings || typeof settings !== "object" || Array.isArray(settings)) {
      return NextResponse.json({ error: "Edit settings must be a JSON object." }, { status: 400 });
    }
    if (!Number.isFinite(settings.trim_start) || !Number.isFinite(settings.trim_end) ||
        settings.trim_start < 0 || settings.trim_end - settings.trim_start < 0.25) {
      return NextResponse.json({ error: "A valid trim range of at least 0.25 seconds is required." }, { status: 400 });
    }
    if (!Array.isArray(settings.captions) || settings.captions.length > 300) {
      return NextResponse.json({ error: "A maximum of 300 caption words is allowed." }, { status: 400 });
    }
    const workerSettings = { ...settings };
    const persistedSettings = { ...settings };
    // Never accept a browser-supplied signed URL. Resolve the current user's saved private logo path server-side.
    delete workerSettings.brand_logo_url;
    delete workerSettings.brand_logo_filename;
    delete persistedSettings.brand_logo_url;
    delete persistedSettings.brand_logo_filename;
    const savedBrandKit = user.user_metadata?.clipforge_brand_kit;
    const logoPath = savedBrandKit && typeof savedBrandKit === "object"
      ? (savedBrandKit as Record<string, unknown>).logoPath
      : null;
    if (typeof logoPath === "string" &&
        new RegExp("^" + user.id + "/brand-kit/[0-9a-f-]{36}[.](png|jpg|webp)$", "i").test(logoPath)) {
      const { data: signedLogo, error: signedLogoError } = await supabase.storage
        .from("brand-assets")
        .createSignedUrl(logoPath, 300);
      if (signedLogoError || !signedLogo?.signedUrl) {
        return NextResponse.json({ error: "Your saved Brand Kit logo is unavailable. Upload it again before saving this edit." }, { status: 409 });
      }
      workerSettings.brand_logo_url = signedLogo.signedUrl;
    }
    // Resolve the logo from authenticated user metadata, never from a browser-supplied URL.
    const savedBrandKit = user.user_metadata?.clipforge_brand_kit;
    const logoPath = savedBrandKit && typeof savedBrandKit === "object"
      ? (savedBrandKit as Record<string, unknown>).logoPath
      : null;
    if (typeof logoPath === "string" &&
        new RegExp("^" + user.id + "/brand-kit/[0-9a-f-]{36}[.](png|jpg|webp)$", "i").test(logoPath)) {
      const { data: signedLogo, error: signedLogoError } = await supabase.storage
        .from("brand-assets")
        .createSignedUrl(logoPath, 300);
      if (signedLogoError || !signedLogo?.signedUrl) {
        return NextResponse.json({ error: "Your saved Brand Kit logo is unavailable. Upload it again before saving this edit." }, { status: 409 });
      }
      workerSettings.brand_logo_url = signedLogo.signedUrl;
    }
    const result = await saveStudioClipEdit(
      job.worker_node_id,
      filename,
      workerSettings as Parameters<typeof saveStudioClipEdit>[2],
    );
    const { error: persistError } = await supabase.from("studio_clip_edits").upsert({
      job_id: job.id,
      edit_id: result.edit_id,
      project_id: job.project_id,
      user_id: user.id,
      clip_name: filename,
      settings: persistedSettings,
      state: result.state,
      failure_reason: result.failure_reason || null,
      updated_at: new Date().toISOString(),
    }, { onConflict: "job_id,edit_id" });
    if (persistError) console.error("Could not persist Studio edit metadata; using temporary backend state:", persistError);
    return NextResponse.json({
      ...result,
      persistenceWarning: persistError
        ? "The durable edit-storage migration is not applied yet. This edit will remain in temporary Studio storage until it is applied."
        : null,
    }, { status: 201, headers: { "Cache-Control": "no-store" } });
  } catch (error) {
    console.error("Studio edit save failed:", error);
    return NextResponse.json(
      { error: error instanceof Error ? error.message : "Could not save clip edits." },
      { status: 502, headers: { "Cache-Control": "no-store" } },
    );
  }
}
