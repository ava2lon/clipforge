import { NextResponse } from "next/server";
import { createClient } from "@/lib/supabase/server";
import { createAdminClient } from "@/lib/supabase/admin";
import { getPublishingProvider } from "@/lib/publishing/providers";
import { getExportPreset } from "@/features/editor/export-presets";
import { isValidTimeZone, zonedTimeToUtcIso } from "@/lib/publishing/timezone";
import {
  buildIdempotencyKey,
  PUBLISHING_PROVIDERS,
  type PublishingProvider,
} from "@/lib/publishing/types";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const noStore = { "Cache-Control": "no-store" } as const;

async function requireUser() {
  const supabase = await createClient();
  const { data: { user }, error } = await supabase.auth.getUser();
  if (error || !user) return null;
  return user;
}

export async function GET() {
  const user = await requireUser();
  if (!user) return NextResponse.json({ error: "Unauthorized" }, { status: 401, headers: noStore });
  const admin = createAdminClient();
  const { data, error } = await admin
    .from("publish_posts")
    .select("*")
    .eq("user_id", user.id)
    .order("created_at", { ascending: false })
    .limit(100);
  if (error) return NextResponse.json({ error: "Publishing history unavailable" }, { status: 503, headers: noStore });
  return NextResponse.json({ posts: data ?? [] }, { headers: noStore });
}

export async function POST(request: Request) {
  const user = await requireUser();
  if (!user) return NextResponse.json({ error: "Unauthorized" }, { status: 401, headers: noStore });

  let body: any;
  try {
    body = await request.json();
  } catch {
    return NextResponse.json({ error: "Bad Request", message: "A JSON body is required." }, { status: 400, headers: noStore });
  }
  const jobId = String(body?.jobId ?? "");
  const clipFilename = String(body?.clipFilename ?? "");
  const providerRaw = String(body?.provider ?? "").toLowerCase();
  const presetId = body?.presetId ? String(body.presetId) : null;
  const caption = String(body?.caption ?? "").slice(0, 2200);
  const hashtags: string[] = Array.isArray(body?.hashtags)
    ? body.hashtags.map((t: unknown) => String(t).trim()).filter(Boolean).slice(0, 30)
    : [];
  const mode = body?.mode === "schedule" ? "schedule" : "draft";
  const timezone = String(body?.timezone ?? "UTC");
  const localScheduledAt = body?.scheduledAtLocal ? String(body.scheduledAtLocal) : null;

  if (!/^[0-9a-f-]{36}$/i.test(jobId)) {
    return NextResponse.json({ error: "Invalid job", message: "jobId must be a ClipForge job UUID." }, { status: 422, headers: noStore });
  }
  if (!/^clip-\d{2}\.mp4$/.test(clipFilename)) {
    return NextResponse.json({ error: "Invalid clip", message: "clipFilename must be a rendered clip file (clip-NN.mp4)." }, { status: 422, headers: noStore });
  }
  if (!(PUBLISHING_PROVIDERS as readonly string[]).includes(providerRaw)) {
    return NextResponse.json({ error: "Unsupported provider" }, { status: 422, headers: noStore });
  }
  const provider = providerRaw as PublishingProvider;
  if (presetId && !getExportPreset(presetId)) {
    return NextResponse.json({ error: "Unknown export preset" }, { status: 422, headers: noStore });
  }
  if (!isValidTimeZone(timezone)) {
    return NextResponse.json({ error: "Invalid timezone", message: "timezone must be an IANA zone such as Africa/Lagos." }, { status: 422, headers: noStore });
  }

  let scheduledAtUtcIso: string | null = null;
  if (mode === "schedule") {
    if (!localScheduledAt) {
      return NextResponse.json({ error: "Missing schedule", message: "scheduledAtLocal is required when scheduling." }, { status: 422, headers: noStore });
    }
    try {
      scheduledAtUtcIso = zonedTimeToUtcIso(localScheduledAt, timezone);
    } catch {
      return NextResponse.json({ error: "Invalid schedule", message: "scheduledAtLocal must be YYYY-MM-DDTHH:mm." }, { status: 422, headers: noStore });
    }
    if (new Date(scheduledAtUtcIso).getTime() <= Date.now()) {
      return NextResponse.json({ error: "Schedule in the past", message: "Choose a future publication time." }, { status: 422, headers: noStore });
    }
  }

  const admin = createAdminClient();
  // Ownership: job -> project -> user (same check as the Studio proxy), and
  // the job must be completed so a rendered clip exists.
  const { data: job } = await admin.from("jobs").select("id, status, project_id").eq("id", jobId).maybeSingle();
  if (!job) return NextResponse.json({ error: "Job not found" }, { status: 404, headers: noStore });
  const { data: project } = await admin.from("projects").select("user_id").eq("id", job.project_id).maybeSingle();
  if (!project || project.user_id !== user.id) {
    return NextResponse.json({ error: "Forbidden" }, { status: 403, headers: noStore });
  }
  if (job.status !== "completed") {
    // Jobs table status vocabulary mirrors the worker: accept COMPLETED too.
    const statusValue = String(job.status ?? "").toLowerCase();
    if (statusValue !== "completed") {
      return NextResponse.json({ error: "Job not completed", message: "Only completed jobs can be published." }, { status: 409, headers: noStore });
    }
  }

  const caps = getPublishingProvider(provider).capabilities();
  if (!caps.oauthConfigured) {
    return NextResponse.json({ error: "Provider not configured", message: caps.unavailableReason }, { status: 503, headers: noStore });
  }
  const { data: connection } = await admin
    .from("oauth_integrations")
    .select("status, is_active")
    .eq("user_id", user.id)
    .eq("provider", provider)
    .maybeSingle();
  if (!connection || connection.is_active === false || connection.status === "needs_reauth") {
    return NextResponse.json({ error: "Account not connected", message: "Connect this provider account before creating a publish post." }, { status: 409, headers: noStore });
  }

  const idempotencyKey = buildIdempotencyKey({
    userId: user.id, jobId, clipFilename, provider, presetId, scheduledAtUtcIso,
  });
  const { data: existing } = await admin
    .from("publish_posts")
    .select("*")
    .eq("idempotency_key", idempotencyKey)
    .maybeSingle();
  if (existing) {
    return NextResponse.json({ post: existing, deduplicated: true }, { headers: noStore });
  }

  const { data: inserted, error: insertError } = await admin
    .from("publish_posts")
    .insert({
      user_id: user.id,
      job_id: jobId,
      clip_filename: clipFilename,
      provider,
      preset_id: presetId,
      caption,
      hashtags,
      status: mode === "schedule" ? "scheduled" : "draft",
      scheduled_at: scheduledAtUtcIso,
      timezone,
      idempotency_key: idempotencyKey,
    })
    .select("*")
    .single();
  if (insertError) {
    // Race with a concurrent identical submission: reconcile to the row.
    if (String(insertError.code) === "23505") {
      const { data: raced } = await admin
        .from("publish_posts")
        .select("*")
        .eq("idempotency_key", idempotencyKey)
        .maybeSingle();
      if (raced) return NextResponse.json({ post: raced, deduplicated: true }, { headers: noStore });
    }
    return NextResponse.json({ error: "Could not create publish post" }, { status: 500, headers: noStore });
  }
  return NextResponse.json({ post: inserted }, { status: 201, headers: noStore });
}
