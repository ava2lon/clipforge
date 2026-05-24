import { NextResponse } from "next/server";
import { jobs } from "@/lib/mock-data";

export async function GET(_request: Request, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const job = jobs.find((item) => item.id === id);

  if (!job) {
    return NextResponse.json(
      {
        id,
        project_id: "unknown",
        status: "queued",
        progress: 0,
        stage: "Waiting for worker",
        eta_seconds: 600
      },
      { status: 200 }
    );
  }

  return NextResponse.json(job);
}
