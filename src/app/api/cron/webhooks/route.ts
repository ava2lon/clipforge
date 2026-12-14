import { timingSafeEqual } from "node:crypto";
import { NextRequest, NextResponse } from "next/server";
import { processDueDeliveries } from "@/lib/developer/delivery";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

/**
 * Webhook delivery worker tick (external scheduler or Vercel Cron).
 * Auth: CRON_SECRET bearer — same pattern as publishing/reconcile crons.
 * Each tick is bounded; deliveries are at-least-once with leased claims.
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
  if (!isAuthorized(request)) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  const result = await processDueDeliveries(20);
  return NextResponse.json({ ...result, timestamp: new Date().toISOString() });
}

export async function GET(request: NextRequest) { return tick(request); }
export async function POST(request: NextRequest) { return tick(request); }
