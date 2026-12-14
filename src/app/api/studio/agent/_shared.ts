import { NextResponse, type NextRequest } from "next/server";
import { createClient } from "@/lib/supabase/server";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export const noStore = { "Cache-Control": "no-store", "X-Content-Type-Options": "nosniff" } as const;

export const WORKFLOW_ID_RE = /^[a-f0-9]{32}$/;
export const UUID_RE = /^[0-9a-fA-F]{8}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{12}$/;
export const WORKER_RE = /^[a-f0-9]{32}$/;
export const CLIP_FILENAME_RE = /^clip-\d{2}\.mp4$/;

type SupabaseServerClient = Awaited<ReturnType<typeof createClient>>;

export async function requireAgentUser(): Promise<
  { supabase: SupabaseServerClient; userId: string } | NextResponse
> {
  const supabase = await createClient();
  const { data: { user }, error } = await supabase.auth.getUser();
  if (error || !user) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401, headers: noStore });
  }
  return { supabase, userId: user.id };
}

export async function parseJsonObject(request: NextRequest): Promise<Record<string, unknown> | null> {
  try {
    const body: unknown = await request.json();
    if (!body || typeof body !== "object" || Array.isArray(body)) return null;
    return body as Record<string, unknown>;
  } catch {
    return null;
  }
}

/**
 * Map backend agent errors to client-safe responses. The studio service
 * embeds the upstream HTTP status and detail in its error message; only
 * validation/not-found/forbidden details (authored by the agent engine as
 * user-facing messages) are forwarded — everything else becomes a generic
 * 502 so internal details never leak.
 */
export function agentErrorResponse(error: unknown, fallback: string): NextResponse {
  const message = error instanceof Error ? error.message : fallback;
  const statusMatch = /HTTP (\d{3})/.exec(message);
  const upstream = statusMatch ? Number(statusMatch[1]) : 502;
  const safe = [400, 403, 404, 409, 422].includes(upstream) ? upstream : 502;
  const detailMatch = /HTTP \d{3}: ([\s\S]*)$/.exec(message);
  const detail = safe === 502 ? fallback : ((detailMatch?.[1] ?? message).trim().slice(0, 500) || fallback);
  console.error("Studio agent request failed:", { status: upstream });
  return NextResponse.json({ error: detail }, { status: safe, headers: noStore });
}

export function jsonOk(payload: unknown, status = 200): NextResponse {
  return NextResponse.json(payload, { status, headers: noStore });
}
