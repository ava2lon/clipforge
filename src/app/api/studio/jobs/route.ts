import { NextRequest, NextResponse } from "next/server";
import { createClient } from "@/lib/supabase/server";
import { fetchAccessibleProject } from "@/lib/workspaces/access";
import { createAdminClient } from "@/lib/supabase/admin";
import { getStudioJob, submitAutoClipJob } from "@/services/ava2lon-studio";
import { assertCanSubmitJob, BillingError } from "@/lib/billing/service";
import { validateTargetLanguages, validateTranscriptionLanguage } from "@/lib/localization/policy";

export const runtime = "nodejs";

const SOURCE_BUCKET = "source-ingestion-buffers";
const SOURCE_URL_TTL_SECONDS = 6 * 60 * 60;

export async function POST(request: NextRequest) {
  const supabase = await createClient();
  const { data: { user }, error: authError } = await supabase.auth.getUser();

  if (authError || !user) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }

  let body: { clientJobId?: string; projectId?: string; mediaUrl?: string; clipPrompt?: string; aspectRatio?: string; captionStyle?: string; captionPosition?: string; audioCleanup?: boolean; transition?: string; transitionDuration?: number; brollAssets?: Array<{ storagePath?: string; keywords?: string[] }>; brollLicense?: string; targetDurationSeconds?: number; minClipSeconds?: number; maxClipSeconds?: number; maxClips?: number; audience?: string; tone?: string; transcriptionLanguage?: string; targetLanguages?: string[] };
  try {
    body = await request.json();
  } catch {
    return NextResponse.json({ error: "Request body must be valid JSON." }, { status: 400 });
  }

  const clientJobId = body.clientJobId?.trim().toLowerCase();
  const projectId = body.projectId?.trim();
  const mediaUrl = body.mediaUrl?.trim();
  if (!clientJobId || !/^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/.test(clientJobId)) {
    return NextResponse.json({ error: "A valid clientJobId UUID v4 is required for safe submission recovery." }, { status: 400 });
  }
  const clipPrompt = body.clipPrompt?.trim();
  const aspectRatio = body.aspectRatio || "9:16";
  const captionStyle = body.captionStyle || "karaoke";
  const captionPosition = body.captionPosition || "bottom";
  const audioCleanup = body.audioCleanup ?? true;
  const transition = body.transition || "none";
  const transitionDuration = body.transitionDuration ?? 0.5;
  const brollAssets = body.brollAssets ?? [];
  if (!Array.isArray(brollAssets) || brollAssets.length > 3) return NextResponse.json({ error: "A maximum of 3 B-roll videos is allowed." }, { status: 400 });
  if (!["none", "fade"].includes(transition)) return NextResponse.json({ error: "Transition must be none or fade." }, { status: 400 });
  if (typeof transitionDuration !== "number" || !Number.isFinite(transitionDuration) || transitionDuration < 0 || transitionDuration > 1.5) return NextResponse.json({ error: "Transition duration must be between 0 and 1.5 seconds." }, { status: 400 });
  if (typeof audioCleanup !== "boolean") {
    return NextResponse.json({ error: "audioCleanup must be a boolean." }, { status: 400 });
  }
  if (!["karaoke", "bold", "minimal"].includes(captionStyle)) {
    return NextResponse.json({ error: "Caption style must be karaoke, bold, or minimal." }, { status: 400 });
  }
  if (!["top", "center", "bottom"].includes(captionPosition)) {
    return NextResponse.json({ error: "Caption position must be top, center, or bottom." }, { status: 400 });
  }
  if (!["9:16", "1:1", "16:9"].includes(aspectRatio)) {
    return NextResponse.json({ error: "Output format must be 9:16, 1:1, or 16:9." }, { status: 400 });
  }
  if (clipPrompt && clipPrompt.length > 500) {
    return NextResponse.json({ error: "Clip discovery prompt must be 500 characters or fewer." }, { status: 400 });
  }
  const selectionFields = [
    ["targetDurationSeconds", body.targetDurationSeconds],
    ["minClipSeconds", body.minClipSeconds],
    ["maxClipSeconds", body.maxClipSeconds],
  ] as const;
  for (const [fieldName, fieldValue] of selectionFields) {
    if (fieldValue !== undefined && (typeof fieldValue !== "number" || !Number.isFinite(fieldValue) || fieldValue <= 0 || fieldValue > 600)) {
      return NextResponse.json({ error: `${fieldName} must be between 0 and 600 seconds.` }, { status: 400 });
    }
  }
  if (body.minClipSeconds !== undefined && body.maxClipSeconds !== undefined && body.minClipSeconds >= body.maxClipSeconds) {
    return NextResponse.json({ error: "minClipSeconds must be less than maxClipSeconds." }, { status: 400 });
  }
  if (body.targetDurationSeconds !== undefined
    && ((body.minClipSeconds !== undefined && body.targetDurationSeconds < body.minClipSeconds)
      || (body.maxClipSeconds !== undefined && body.targetDurationSeconds > body.maxClipSeconds))) {
    return NextResponse.json({ error: "targetDurationSeconds must be within min/max clip seconds." }, { status: 400 });
  }
  if (body.maxClips !== undefined && (!Number.isInteger(body.maxClips) || body.maxClips < 1 || body.maxClips > 20)) {
    return NextResponse.json({ error: "maxClips must be between 1 and 20." }, { status: 400 });
  }
  if (body.audience !== undefined && !["entrepreneurs", "business_professionals", "students", "creators", "technology", "entertainment"].includes(body.audience)) {
    return NextResponse.json({ error: "audience must be a supported target audience." }, { status: 400 });
  }
  // Phase 15 localization options (validated here; backend re-validates).
  let transcriptionLanguage: string | undefined;
  if (body.transcriptionLanguage !== undefined) {
    if (typeof body.transcriptionLanguage !== "string") return NextResponse.json({ error: "transcriptionLanguage must be a string." }, { status: 400 });
    try { transcriptionLanguage = validateTranscriptionLanguage(body.transcriptionLanguage) ?? undefined; }
    catch { return NextResponse.json({ error: "Unsupported transcriptionLanguage." }, { status: 400 }); }
  }
  let targetLanguages: string[] | undefined;
  if (body.targetLanguages !== undefined) {
    try { targetLanguages = validateTargetLanguages(body.targetLanguages); }
    catch (error) { return NextResponse.json({ error: error instanceof Error ? error.message : "Unsupported targetLanguages." }, { status: 400 }); }
    if (!targetLanguages.length) targetLanguages = undefined;
  }
  if (body.tone !== undefined && !["informative", "entertaining", "motivational", "neutral"].includes(body.tone)) {
    return NextResponse.json({ error: "tone must be informative, entertaining, motivational, or neutral." }, { status: 400 });
  }
  if (!projectId) {
    return NextResponse.json({ error: "projectId is required." }, { status: 400 });
  }

  const { data: ownedProject } = await supabase
    .from("projects")
    .select("id, team_id, storage_path")
    .eq("id", projectId)
    .eq("user_id", user.id)
    .maybeSingle();

  let project = ownedProject;
  if (!project) {
    // Shared workspace projects: an editor of the project's workspace may
    // submit jobs; quota is still reserved against the submitting user.
    const access = await fetchAccessibleProject(supabase, projectId, user.id, "editor");
    if (access) {
      const { data: sharedProject } = await supabase
        .from("projects")
        .select("id, team_id, storage_path")
        .eq("id", projectId)
        .maybeSingle();
      project = sharedProject;
    }
  }

  if (!project) {
    return NextResponse.json({ error: "Project not found or access denied." }, { status: 404 });
  }

  // The client chooses the UUID before sending the request. Replays (including
  // requests whose original HTTP response was lost) resolve to the same job row.
  const { data: existingJob, error: existingJobError } = await supabase
    .from("jobs")
    .select("id, project_id, status, progress, stage")
    .eq("id", clientJobId)
    .maybeSingle();

  if (existingJobError) {
    console.error("Could not check idempotent ClipForge job:", existingJobError);
    return NextResponse.json({ error: "Could not verify the submission request. Retry safely with the same request ID." }, { status: 503 });
  }
  if (existingJob) {
    if (existingJob.project_id !== project.id) {
      return NextResponse.json({ error: "This request ID is already associated with another project." }, { status: 409 });
    }
    return NextResponse.json({
      success: true,
      jobId: existingJob.id,
      status: existingJob.status === "completed" ? "completed"
        : existingJob.status === "failed" ? "failed" : "processing",
      progress: existingJob.progress,
      stage: existingJob.stage,
      trackingPending: true,
      idempotentReplay: true,
    }, { status: 202, headers: { "Cache-Control": "no-store" } });
  }

  let sourceUrl = mediaUrl;
  if (sourceUrl) {
    if (sourceUrl.length > 2048) {
      return NextResponse.json({ error: "Source URL must be 2,048 characters or fewer." }, { status: 400 });
    }
    try {
      const parsed = new URL(sourceUrl);
      if (parsed.protocol !== "https:" || parsed.username || parsed.password || parsed.hash) {
        return NextResponse.json({ error: "Source URL must be HTTPS and cannot contain credentials or fragments." }, { status: 400 });
      }
    } catch {
      return NextResponse.json({ error: "A valid source URL is required." }, { status: 400 });
    }
  } else {
    if (!project.storage_path) {
      return NextResponse.json(
        { error: "This project has no uploaded source video in Supabase Storage." },
        { status: 422 }
      );
    }

    const { data: signedAsset, error: signingError } = await supabase.storage
      .from(SOURCE_BUCKET)
      .createSignedUrl(project.storage_path, SOURCE_URL_TTL_SECONDS);

    if (signingError || !signedAsset?.signedUrl) {
      console.error("Failed to sign source video for Studio:", signingError);
      return NextResponse.json({ error: "Could not create a temporary source-video URL." }, { status: 500 });
    }
    sourceUrl = signedAsset.signedUrl;
  }

  const brollLicense = typeof body.brollLicense === "string" ? body.brollLicense.trim().slice(0, 120) : "";
  if (body.brollLicense !== undefined && (typeof body.brollLicense !== "string" || body.brollLicense.length > 120)) {
    return NextResponse.json({ error: "B-roll licence note must be a string of at most 120 characters." }, { status: 400 });
  }
  const brollAssetsForStudio: Array<{ url: string; keywords: string[]; source?: string; license?: string }> = [];
  for (const asset of brollAssets) {
    const storagePath = asset?.storagePath?.trim() || "";
    const keywords = Array.isArray(asset?.keywords)
      ? asset.keywords.map((value) => typeof value === "string" ? value.trim() : "").filter(Boolean)
      : [];
    const expectedPrefix = `${user.id}/${projectId}/broll/`;
    if (!storagePath.startsWith(expectedPrefix) || storagePath.includes("..") || storagePath.includes("\\") || storagePath.slice(expectedPrefix.length).includes("/")) {
      return NextResponse.json({ error: "Invalid B-roll storage path." }, { status: 400 });
    }
    if (keywords.length < 1 || keywords.length > 8 || keywords.some((keyword) => keyword.length > 40)) {
      return NextResponse.json({ error: "Each B-roll video needs 1–8 keywords, each no longer than 40 characters." }, { status: 400 });
    }
    const { data: signedBroll, error: brollSigningError } = await supabase.storage
      .from(SOURCE_BUCKET)
      .createSignedUrl(storagePath, SOURCE_URL_TTL_SECONDS);
    if (brollSigningError || !signedBroll?.signedUrl) {
      console.error("Failed to sign B-roll asset for Studio:", brollSigningError);
      return NextResponse.json({ error: "Could not create a temporary B-roll URL." }, { status: 500 });
    }
    brollAssetsForStudio.push(brollLicense
      ? { url: signedBroll.signedUrl, keywords, source: "user-upload", license: brollLicense }
      : { url: signedBroll.signedUrl, keywords });
  }

  let admin: ReturnType<typeof createAdminClient>;
  try {
    admin = createAdminClient();
  } catch (error) {
    console.error("ClipForge quota service is unavailable:", error);
    return NextResponse.json(
      { error: "Usage reservation is temporarily unavailable. Please retry." },
      { status: 503 },
    );
  }

  const { data: projectWsRow } = await admin.from("projects").select("workspace_id").eq("id", project.id).maybeSingle();
  try { await assertCanSubmitJob(admin, { userId: user.id, workspaceId: projectWsRow?.workspace_id ?? null }); }
  catch (error) {
    if (error instanceof BillingError) return NextResponse.json({ error: error.message, code: "billing_limit" }, { status: error.status });
    console.error("Entitlement check failed for job submission:", error);
    return NextResponse.json({ error: "Could not verify your plan entitlement. Please retry." }, { status: 503 });
  }

  const { data: job, error: insertError } = await supabase
    .from("jobs")
    .insert({
      id: clientJobId,
      project_id: project.id,
      status: "queued",
      progress: 0,
      stage: "Submitting source to Ava2lon Studio",
      eta_seconds: null,
      worker_node_id: null,
    })
    .select("id")
    .single();

  if (insertError || !job) {
    // A concurrent replay may have inserted the same idempotency key first.
    if (insertError?.code === "23505") {
      const { data: replayedJob, error: replayLookupError } = await supabase
        .from("jobs")
        .select("id, project_id, status, progress, stage")
        .eq("id", clientJobId)
        .maybeSingle();
      if (!replayLookupError && replayedJob && replayedJob.project_id === project.id) {
        return NextResponse.json({
          success: true,
          jobId: replayedJob.id,
          status: replayedJob.status === "completed" ? "completed"
            : replayedJob.status === "failed" ? "failed" : "processing",
          progress: replayedJob.progress,
          stage: replayedJob.stage,
          trackingPending: true,
          idempotentReplay: true,
        }, { status: 202, headers: { "Cache-Control": "no-store" } });
      }
      if (!replayLookupError && replayedJob) {
        return NextResponse.json({ error: "This request ID is already associated with another project." }, { status: 409 });
      }
    }
    console.error("Failed to create ClipForge job record:", insertError);
    return NextResponse.json({ error: "Could not create a job record. Retry with the same request ID." }, { status: 500 });
  }

  let reservedMinutes: number | null = null;
  let reservationErrorMessage: string | null = null;
  try {
    const reservation = await admin.rpc(
      "reserve_clipforge_job_quota",
      { p_user_id: user.id, p_job_id: job.id },
    );
    reservationErrorMessage = reservation.error?.message ?? null;
    if (!reservationErrorMessage && typeof reservation.data === "number") {
      reservedMinutes = reservation.data;
    } else if (!reservationErrorMessage) {
      reservationErrorMessage = "Quota reservation returned no allocation.";
    }
  } catch (error) {
    reservationErrorMessage = error instanceof Error ? error.message : "Quota reservation request failed.";
  }

  if (reservationErrorMessage || reservedMinutes === null) {
    // A request timeout can occur after Postgres committed the reservation.
    // Release idempotently before attempting to delete the temporary job row.
    try {
      const { error: releaseError } = await admin.rpc("settle_clipforge_job_quota", {
        p_user_id: user.id,
        p_job_id: job.id,
        p_source_duration_seconds: null,
        p_completed: false,
      });
      if (releaseError && !releaseError.message.toLowerCase().includes("not found")) {
        console.error("Could not release an uncertain quota reservation:", releaseError);
      }
    } catch (releaseError) {
      console.error("Could not release an uncertain quota reservation:", releaseError);
    }
    const { error: cleanupError } = await supabase.from("jobs").delete().eq("id", job.id);
    if (cleanupError) {
      console.error("Could not remove a job rejected before Studio submission:", cleanupError);
    }
    const quotaExceeded = reservationErrorMessage?.includes("USAGE_QUOTA_EXCEEDED");
    if (quotaExceeded) {
      return NextResponse.json(
        { error: "Your processing allocation is exhausted. Upgrade your plan or contact support to increase the allocation." },
        { status: 402 },
      );
    }
    console.error("Could not reserve ClipForge usage quota:", reservationErrorMessage);
    return NextResponse.json({ error: "Could not reserve processing quota. Please retry." }, { status: 503 });
  }

  const expectedStudioJobId = job.id.replace(/-/g, "");
  try {
    const { error: prelinkError } = await admin
      .from("studio_usage_reservations")
      .update({ worker_node_id: expectedStudioJobId, updated_at: new Date().toISOString() })
      .eq("job_id", job.id)
      .eq("user_id", user.id)
      .eq("state", "RESERVED");
    if (prelinkError) {
      console.error("Could not prelink deterministic Studio worker ID:", prelinkError);
    }
  } catch (prelinkError) {
    // Continue submission: the jobs row and returned worker ID are secondary
    // persistence paths, and the reservation remains held if the outcome is ambiguous.
    console.error("Could not prelink deterministic Studio worker ID:", prelinkError);
  }

  let studioAccepted = false;
  let acceptedStudioJobId: string | null = null;
  try {
    const maxSourceDurationSeconds = reservedMinutes > 0 ? reservedMinutes * 60 : undefined;
    const studioJob = await submitAutoClipJob(sourceUrl!, clipPrompt, aspectRatio, captionStyle as "karaoke" | "bold" | "minimal", captionPosition as "top" | "center" | "bottom", audioCleanup, transition as "none" | "fade", transitionDuration, brollAssetsForStudio, maxSourceDurationSeconds, expectedStudioJobId, { targetDurationSeconds: body.targetDurationSeconds, minClipSeconds: body.minClipSeconds, maxClipSeconds: body.maxClipSeconds, maxClips: body.maxClips, audience: body.audience as "entrepreneurs" | "business_professionals" | "students" | "creators" | "technology" | "entertainment" | undefined, tone: body.tone as "informative" | "entertaining" | "motivational" | "neutral" | undefined, transcriptionLanguage, targetLanguages });
    studioAccepted = true;
    acceptedStudioJobId = studioJob.job_id;

    // Keep the worker reference in the durable reservation ledger as a recovery
    // path if the jobs-row update below fails after Studio has accepted the job.
    const { data: linkedReservation, error: reservationLinkError } = await admin
      .from("studio_usage_reservations")
      .update({ worker_node_id: studioJob.job_id, updated_at: new Date().toISOString() })
      .eq("job_id", job.id)
      .eq("user_id", user.id)
      .eq("state", "RESERVED")
      .select("id")
      .maybeSingle();

    if (reservationLinkError || !linkedReservation) {
      console.error("Could not persist Studio worker ID to usage ledger:", reservationLinkError);
    }

    const { error: updateError } = await supabase
      .from("jobs")
      .update({
        worker_node_id: studioJob.job_id,
        status: "processing",
        progress: 5,
        stage: "Queued in Ava2lon Studio",
      })
      .eq("id", job.id);

    if (updateError) {
      const { error: privilegedUpdateError } = await admin
        .from("jobs")
        .update({
          worker_node_id: studioJob.job_id,
          status: "processing",
          progress: 5,
          stage: "Queued in Ava2lon Studio",
        })
        .eq("id", job.id);

      if (privilegedUpdateError) {
        console.error("Studio accepted the job but neither authenticated nor privileged tracking writes succeeded:", {
          updateError,
          privilegedUpdateError,
        });
        // The reservation already contains the deterministic worker ID. Keep
        // the job admitted and let status polling / cron reconciliation repair it.
        return NextResponse.json(
          {
            success: true,
            jobId: job.id,
            studioJobId: studioJob.job_id,
            status: "processing",
            trackingPending: true,
          },
          { status: 202, headers: { "Cache-Control": "no-store" } },
        );
      }
    }

    return NextResponse.json(
      { success: true, jobId: job.id, studioJobId: studioJob.job_id, status: "processing" },
      { status: 202, headers: { "Cache-Control": "no-store" } }
    );
  } catch (error) {
    if (!studioAccepted) {
      try {
        const recovered = await getStudioJob(expectedStudioJobId);
        studioAccepted = true;
        acceptedStudioJobId = recovered.job_id;
        const recoveredState = String(recovered.state || "PENDING").toUpperCase();
        console.error("Studio submission response was ambiguous; recovered the deterministic worker job:", {
          jobId: job.id,
          studioJobId: recovered.job_id,
          state: recoveredState,
        });
        await admin.from("studio_usage_reservations")
          .update({ worker_node_id: recovered.job_id, updated_at: new Date().toISOString() })
          .eq("job_id", job.id)
          .eq("user_id", user.id);
        await admin.from("jobs")
          .update({ worker_node_id: recovered.job_id })
          .eq("id", job.id);
        return NextResponse.json(
          {
            success: true,
            jobId: job.id,
            studioJobId: recovered.job_id,
            status: recoveredState === "COMPLETED" ? "completed"
              : recoveredState === "FAILED" || recoveredState === "CANCELLED" ? "failed"
              : "processing",
            trackingPending: true,
          },
          { status: 202, headers: { "Cache-Control": "no-store" } },
        );
      } catch (recoveryError) {
        const message = recoveryError instanceof Error ? recoveryError.message : String(recoveryError);
        const statusMatch = message.match(/HTTP (\d{3})/);
        const httpStatus = statusMatch ? Number(statusMatch[1]) : null;
        const definitiveNoJob =
          (httpStatus !== null && httpStatus >= 400 && httpStatus < 500 && ![408, 409, 425, 429].includes(httpStatus)) ||
          /API_KEY is not configured|URL must use HTTPS/.test(message);

        if (!definitiveNoJob) {
          // The lookup itself failed, so acceptance is still ambiguous. Keep
          // the reservation and deterministic worker reference for recovery.
          console.error("Studio submission and deterministic status lookup are inconclusive; reservation retained:", {
            jobId: job.id,
            studioJobId: expectedStudioJobId,
            error: message,
          });
          return NextResponse.json(
            {
              success: true,
              jobId: job.id,
              studioJobId: expectedStudioJobId,
              status: "processing",
              trackingPending: true,
            },
            { status: 202, headers: { "Cache-Control": "no-store" } },
          );
        }

        console.error("Studio definitively did not create the submitted job:", message);
      }
    }

    if (studioAccepted) {
      // The worker may still be processing. Never release quota or mark the
      // job failed after an ambiguous post-acceptance failure.
      console.error("Studio accepted the job but follow-up tracking failed; reservation retained:", acceptedStudioJobId, error);
      return NextResponse.json(
        {
          success: true,
          jobId: job.id,
          studioJobId: acceptedStudioJobId,
          status: "processing",
          trackingPending: true,
        },
        { status: 202, headers: { "Cache-Control": "no-store" } },
      );
    }


    try {
      const { error: releaseError } = await admin.rpc("settle_clipforge_job_quota", {
        p_user_id: user.id,
        p_job_id: job.id,
        p_source_duration_seconds: null,
        p_completed: false,
      });
      if (releaseError) {
        console.error("Studio submission failed and its quota reservation could not be released:", releaseError);
      }
    } catch (releaseError) {
      console.error("Studio submission failed and its quota reservation could not be released:", releaseError);
    }
    await supabase.from("jobs").update({
      status: "failed",
      progress: 100,
      stage: "Ava2lon Studio submission failed",
    }).eq("id", job.id);

    console.error("Ava2lon Studio submission failed:", error);
    return NextResponse.json(
      { error: error instanceof Error ? error.message : "Studio submission failed." },
      { status: 502 }
    );
  }
}
