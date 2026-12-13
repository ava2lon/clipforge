import { timingSafeEqual } from "node:crypto";
import { NextRequest, NextResponse } from "next/server";
import { processDueScheduledPosts, refreshInsightsBatch } from "@/lib/publishing/service";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

/**
 * Publishing worker tick (Vercel Cron or external scheduler).
 * Auth: CRON_SECRET bearer token, same pattern as reconcile-usage.
 * Configure the schedule in vercel.json / deployment docs; each tick is
 * bounded (5 publishes, 10 insight refreshes).
 */
function isAuthorized(request: NextRequest): boolean {
  const expected = process.env.CRON_SECRET;
  const authorization = request.headers.get("authorization") || "";
  const prefix = "Bearer ";
  if (!expected || !authorization.startsWith(prefix)) return false;
  const supplied = authorization.slice(prefix.length);
  if (!supplied) return false;
  const expectedBytes = Buffer.from(expected, "utf8");
  const suppliedBytes = Buffer.from(supplied, "utf8");
  return expectedBytes.length === suppliedBytes.length && timingSafeEqual(expectedBytes, suppliedBytes);
}

async function tick(request: NextRequest) {
  if (!isAuthorized(request)) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }
  const due = await processDueScheduledPosts(5);
  const insights = await refreshInsightsBatch(10);
  return NextResponse.json({ due, insights, timestamp: new Date().toISOString() });
}

export async function GET(request: NextRequest) {
  return tick(request);
}

export async function POST(request: NextRequest) {
  return tick(request);
}
