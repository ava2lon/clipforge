import { NextResponse } from "next/server";
import { createClient } from "@/lib/supabase/server";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function requireUser() {
  const supabase = await createClient();
  const { data: { user }, error } = await supabase.auth.getUser();
  if (error || !user) return null;
  return user;
}

export function unauthorized() {
  return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
}

export function upstreamError(error: unknown, fallback: string) {
  const status = (error as { status?: number } | null)?.status;
  const message = error instanceof Error ? error.message : fallback;
  if (status === 503) return NextResponse.json({ error: message, code: "localization_unavailable" }, { status: 503 });
  if (status === 422 || status === 400) return NextResponse.json({ error: message, code: "localization_validation" }, { status: 422 });
  console.error("Localization route failed:", error);
  return NextResponse.json({ error: fallback }, { status: 500 });
}

export async function parseBody(request: Request): Promise<Record<string, any> | null> {
  try { const b = await request.json(); return b && typeof b === "object" ? b : null; } catch { return null; }
}
