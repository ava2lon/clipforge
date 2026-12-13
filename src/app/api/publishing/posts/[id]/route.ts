import { NextResponse } from "next/server";
import { createClient } from "@/lib/supabase/server";
import { createAdminClient } from "@/lib/supabase/admin";
import { cancelPostById, publishPostById, PublishError, retryPostById } from "@/lib/publishing/service";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const noStore = { "Cache-Control": "no-store" } as const;

async function requireOwnedPost(id: string) {
  const supabase = await createClient();
  const { data: { user }, error } = await supabase.auth.getUser();
  if (error || !user) return { status: 401 as const, body: { error: "Unauthorized" } };
  const admin = createAdminClient();
  const { data: post } = await admin
    .from("publish_posts")
    .select("*")
    .eq("id", id)
    .eq("user_id", user.id)
    .maybeSingle();
  if (!post) return { status: 404 as const, body: { error: "Publish post not found" } };
  return { post };
}

export async function GET(_request: Request, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const owned = await requireOwnedPost(id);
  if (!("post" in owned)) return NextResponse.json(owned.body, { status: owned.status, headers: noStore });
  return NextResponse.json({ post: owned.post }, { headers: noStore });
}

export async function POST(request: Request, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const owned = await requireOwnedPost(id);
  if (!("post" in owned)) return NextResponse.json(owned.body, { status: owned.status, headers: noStore });

  let action = "";
  let confirmUnknownOutcome = false;
  try {
    const body: any = await request.json().catch(() => ({}));
    action = String(body?.action ?? "");
    confirmUnknownOutcome = body?.confirmUnknownOutcome === true;
  } catch {
    action = "";
  }

  try {
    if (action === "publish") {
      const status = await publishPostById(id);
      return NextResponse.json({ status, message: status === "published" ? "Provider confirmed publication." : "Publishing failed; see failure details." }, { headers: noStore });
    }
    if (action === "cancel") {
      const cancelled = await cancelPostById(id);
      if (!cancelled) {
        return NextResponse.json({ error: "Cannot cancel", message: "Only draft, scheduled, or queued posts can be cancelled." }, { status: 409, headers: noStore });
      }
      return NextResponse.json({ status: "cancelled" }, { headers: noStore });
    }
    if (action === "retry") {
      const status = await retryPostById(id, confirmUnknownOutcome);
      return NextResponse.json({ status }, { headers: noStore });
    }
    return NextResponse.json({ error: "Unknown action", message: "action must be publish, cancel, or retry." }, { status: 422, headers: noStore });
  } catch (err) {
    if (err instanceof PublishError) {
      return NextResponse.json({ error: "Publishing action rejected", message: err.message, category: err.category }, { status: 409, headers: noStore });
    }
    return NextResponse.json({ error: "Publishing action failed" }, { status: 500, headers: noStore });
  }
}
