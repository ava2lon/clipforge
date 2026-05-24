import { NextResponse } from "next/server";
import { clips } from "@/lib/mock-data";

export async function GET(_request: Request, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const clip = clips.find((item) => item.id === id);

  if (!clip) {
    return NextResponse.json({ error: "Clip not found." }, { status: 404 });
  }

  return NextResponse.json({
    url: clip.video_url,
    expiresAt: new Date(Date.now() + 1000 * 60 * 15).toISOString()
  });
}
