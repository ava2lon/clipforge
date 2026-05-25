import { NextRequest, NextResponse } from "next/server";
import { createClient } from "@supabase/supabase-js";
import { cookies } from "next/headers";
import { Queue } from "bullmq";
import IORedis from "ioredis";

type RouteParams = {
  params: Promise<{ id: string }>;
};

// --------------------------------------------------------------------------
// SERVERLESS-SAFE LAZY SINGLETON INITIALIZATION PATTERN
// --------------------------------------------------------------------------
interface GlobalWithRedis {
  _redisTrackingPoolInstance?: IORedis;
  _videoTrackingQueueInstance?: Queue;
}

const globalRef = global as unknown as GlobalWithRedis;

function getRedisConnection(): IORedis {
  if (!globalRef._redisTrackingPoolInstance) {
    globalRef._redisTrackingPoolInstance = new IORedis(
      process.env.REDIS_URL || "redis://127.0.0.1:6379",
      {
        maxRetriesPerRequest: null, // Critical flag mandatory for BullMQ drivers
        lazyConnect: true,         // FIX: Prevents TCP handshakes during static build evaluation sweeps
      }
    );
  }
  return globalRef._redisTrackingPoolInstance;
}

function getTrackingQueue(): Queue {
  if (!globalRef._videoTrackingQueueInstance) {
    globalRef._videoTrackingQueueInstance = new Queue("video-ingestion-pipeline", {
      connection: getRedisConnection(),
    });
  }
  return globalRef._videoTrackingQueueInstance;
}

// --------------------------------------------------------------------------
// HTTP GET ROUTE EXECUTOR
// --------------------------------------------------------------------------
export async function GET(request: NextRequest, { params }: RouteParams) {
  try {
    const { id: jobId } = await params;
    const cookieStore = await cookies();

    // 1. Parameter Boundary Guard
    if (!jobId) {
      return NextResponse.json(
        { error: "Bad Request", message: "Dynamic path parameter 'id' is required." },
        { status: 400 }
      );
    }

    // 2. Instantiate Authenticated Administrative Supabase Client Link
    const supabase = createClient(
      process.env.NEXT_PUBLIC_SUPABASE_URL!,
      process.env.SUPABASE_SERVICE_ROLE_KEY!, // Safe service-role bypass to cross-reference jobs across rows
      {
        auth: {
          persistSession: false,
          autoRefreshToken: false,
        },
      }
    );

    // Extract authorization token from cookie context
    const token = cookieStore.get("sb-access-token")?.value;
    if (!token) {
      return NextResponse.json(
        { error: "Unauthorized", message: "Missing or expired authorization credentials." },
        { status: 401 }
      );
    }

    // Resolve user context identity profile
    const { data: { user }, error: authError } = await supabase.auth.getUser(token);
    if (authError || !user?.id) {
      return NextResponse.json(
        { error: "Unauthorized", message: "User session validation failed." },
        { status: 401 }
      );
    }

    // 3. Query the System Ledger (Supabase) for Persistent Historical Records
    const { data: job, error: dbError } = await supabase
      .from("clip_jobs")
      .select("id, project_id, status, progress, current_stage, eta_seconds, error_logs, created_at, updated_at")
      .eq("id", jobId)
      .eq("user_id", user.id) // Strict tenant data isolation constraint
      .maybeSingle();

    if (dbError) {
      console.error("Database querying failure during status loop tracking:", dbError);
      return NextResponse.json(
        { error: "Internal Server Error", message: "Failed to pull tracking state matrices from backend storage." },
        { status: 500 }
      );
    }

    // 4. Absolute Missing Boundary Resolution: Return a clean 404 instead of faking queues
    if (!job) {
      return NextResponse.json(
        { 
          error: "Not Found", 
          message: `The execution task matching token hash '${jobId}' does not exist or has been cleared from storage ledger logs.` 
        },
        { status: 404 }
      );
    }

    // 5. Runtime Redis Queue Cross-Reference (Optional Optimization Layer)
    let liveQueueMetrics = {};
    if (["queued", "processing"].includes(job.status)) {
      try {
        const videoIngestionQueue = getTrackingQueue();
        const bullJob = await videoIngestionQueue.getJob(jobId);
        
        if (bullJob) {
          const state = await bullJob.getState();
          const progress = bullJob.progress;
          
          liveQueueMetrics = {
            queueState: state, // returns "active" | "waiting" | "delayed" | "failed"
            queueProgress: typeof progress === "number" ? progress : null,
            attemptsMade: bullJob.attemptsMade,
          };
        }
      } catch (redisError) {
        // Log caching failures, but don't crash the thread. Fall back gracefully to database metrics.
        console.warn("Telemetry polling bypass skipped from Redis caches:", redisError);
      }
    }

    // 6. Return Polled Structural State Parameters
    return NextResponse.json(
      {
        success: true,
        id: job.id,
        projectId: job.project_id,
        status: job.status, // "queued" | "processing" | "completed" | "failed"
        progress: job.progress,
        stage: job.current_stage,
        etaSeconds: job.eta_seconds,
        errorLogs: job.status === "failed" ? job.error_logs : null,
        liveMetrics: Object.keys(liveQueueMetrics).length > 0 ? liveQueueMetrics : null,
        timestamps: {
          created: job.created_at,
          synchronized: job.updated_at
        }
      },
      {
        status: 200,
        headers: {
          // Instruct client dashboards to refresh states on every cycle with no cache retention hooks
          "Cache-Control": "private, no-store, max-age=0, must-revalidate",
          "Pragma": "no-cache"
        }
      }
    );

  } catch (error) {
    console.error("Critical Interception Loop Breakdown inside Job Tracker:", error);
    return NextResponse.json(
      {
        error: "Internal Server Error",
        message: error instanceof Error ? error.message : "An unexpected block halted telemetry polling pipelines.",
      },
      { status: 500 }
    );
  }
}
