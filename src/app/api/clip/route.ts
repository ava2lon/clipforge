import { NextRequest, NextResponse } from "next/server";
import { createClient } from "@supabase/supabase-js";
import { cookies } from "next/headers";
import { Queue } from "bullmq";
import IORedis from "ioredis";

// Explicit input contract mirroring your system's AI Gateway requirements
interface ClipJobPayload {
  projectId: string;
  sourceUrl: string; // The target uncompressed raw source MP4 video file asset path
  clippingStrategy?: "semantic_hooks" | "high_retention" | "engagement_peaks";
  targetPacing?: "fast_paced" | "cinematic" | "standard";
}

// --------------------------------------------------------------------------
// SERVERLESS-SAFE LAZY SINGLETON INITIALIZATION PATTERN
// --------------------------------------------------------------------------
// Maintains a single cached instance across serverless execution environments
interface GlobalWithRedis {
  _redisConnectionPoolInstance?: IORedis;
  _videoIngestionQueueInstance?: Queue;
}

const globalRef = global as unknown as GlobalWithRedis;

function getRedisConnection(): IORedis {
  if (!globalRef._redisConnectionPoolInstance) {
    globalRef._redisConnectionPoolInstance = new IORedis(
      process.env.REDIS_URL || "redis://127.0.0.1:6379",
      {
        maxRetriesPerRequest: null, // Critical flag mandatory for BullMQ drivers
        lazyConnect: true,         // FIX: Prevents TCP handshakes during static build evaluation sweeps
      }
    );
  }
  return globalRef._redisConnectionPoolInstance;
}

function getIngestionQueue(): Queue {
  if (!globalRef._videoIngestionQueueInstance) {
    globalRef._videoIngestionQueueInstance = new Queue("video-ingestion-pipeline", {
      connection: getRedisConnection(),
      defaultJobOptions: {
        attempts: 3, // Linear backoff retry matrix to defend against ephemeral network failures
        backoff: {
          type: "exponential",
          delay: 5000,
        },
        removeOnComplete: { age: 3600 }, // Auto-purge historical memory footprints from Redis after 1 hour
        removeOnFail: { age: 86400 },   // Keep failures for 24 hours to support administrative inspection
      },
    });
  }
  return globalRef._videoIngestionQueueInstance;
}

// --------------------------------------------------------------------------
// HTTP ROUTE EXECUTOR
// --------------------------------------------------------------------------
export async function POST(request: NextRequest) {
  try {
    const cookieStore = await cookies();
    const body = (await request.json()) as Partial<ClipJobPayload>;
    const { projectId, sourceUrl, clippingStrategy = "semantic_hooks", targetPacing = "fast_paced" } = body;

    // 1. Parameter Boundary Guards
    if (!projectId || !sourceUrl) {
      return NextResponse.json(
        { 
          error: "Bad Request", 
          message: "Both 'projectId' and 'sourceUrl' are required to initialize an engine transcoding job." 
        },
        { status: 400 }
      );
    }

    // 2. Extract and Validate Authenticated User Context
    const supabase = createClient(
      process.env.NEXT_PUBLIC_SUPABASE_URL!,
      process.env.SUPABASE_SERVICE_ROLE_KEY!, // Safe service-role bypass for transactional integrity checks
      { auth: { persistSession: false, autoRefreshToken: false } }
    );

    const token = cookieStore.get("sb-access-token")?.value;
    if (!token) {
      return NextResponse.json(
        { error: "Unauthorized", message: "Missing or expired user session credentials." },
        { status: 401 }
      );
    }

    const { data: { user }, error: authError } = await supabase.auth.getUser(token);
    if (authError || !user?.id) {
      return NextResponse.json(
        { error: "Unauthorized", message: "User context verification failed." },
        { status: 401 }
      );
    }

    // 3. Verify Database Integrity (Ensure the target project exists and belongs to the user)
    const { data: project, error: projectError } = await supabase
      .from("projects")
      .select("id, name, workspace_id")
      .eq("id", projectId)
      .eq("user_id", user.id)
      .single();

    if (projectError || !project) {
      return NextResponse.json(
        { 
          error: "Not Found", 
          message: "The requested project context could not be located or verified under your active credentials." 
        },
        { status: 404 }
      );
    }

    // 4. Check for Extant Active Transcoding Jobs to prevent duplicate concurrency spikes
    const { data: activeJob } = await supabase
      .from("clip_jobs")
      .select("id")
      .eq("project_id", projectId)
      .in("status", ["queued", "processing"])
      .maybeSingle();

    if (activeJob) {
      return NextResponse.json(
        { 
          error: "Conflict", 
          message: "An active clipping pipeline is already processing for this project instance. Multi-concurrency loops are blocked." 
        },
        { status: 409 }
      );
    }

    // 5. Establish Initial Database Job Record State
    const { data: dbJob, error: jobInsertionError } = await supabase
      .from("clip_jobs")
      .insert({
        user_id: user.id,
        project_id: projectId,
        workspace_id: project.workspace_id,
        status: "queued",
        progress: 0,
        current_stage: "Ingestion Queue Allocation",
        strategy: clippingStrategy,
        pacing: targetPacing,
        source_media_url: sourceUrl
      })
      .select("id, created_at")
      .single();

    if (jobInsertionError || !dbJob) {
      console.error("Database tracking write failure:", jobInsertionError);
      return NextResponse.json(
        { error: "Internal Server Error", message: "Failed to write tracking metrics to the system ledger." },
        { status: 500 }
      );
    }

    // 6. Resolve Safe Connection Instances and Enqueue Task into Redis Message Broker
    const queue = getIngestionQueue();
    const bullJob = await queue.add(`clip_${dbJob.id}`, {
      jobId: dbJob.id,
      userId: user.id,
      projectId: projectId,
      workspaceId: project.workspace_id,
      sourceUrl: sourceUrl,
      clippingStrategy,
      targetPacing
    }, {
      jobId: dbJob.id // Forces a strict 1:1 map parity between Redis keys and Supabase rows
    });

    // 7. Return Normalized, Async-Acknowledge Response Frame
    return NextResponse.json(
      {
        success: true,
        jobId: dbJob.id,
        projectId: projectId,
        status: "queued",
        progress: 0,
        stage: "Queued for automated AI worker",
        queueTrackingId: bullJob.id,
        createdAt: dbJob.created_at
      },
      { status: 202 } // HTTP Status Code 202: Accepted (Standard behavior for decoupled, async operations)
    );

  } catch (error) {
    console.error("Critical Failure in Clip Ingestion Handler:", error);
    return NextResponse.json(
      {
        error: "Internal Server Error",
        message: error instanceof Error ? error.message : "An unhandled error blocked background queue registration.",
      },
      { status: 500 }
    );
  }
}
