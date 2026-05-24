import { NextResponse } from "next/server";

export async function POST(request: Request) {
  const formData = await request.formData();
  const file = formData.get("file");

  if (!(file instanceof File)) {
    return NextResponse.json({ error: "A media file is required." }, { status: 400 });
  }

  return NextResponse.json({
    uploadId: `upl_${crypto.randomUUID()}`,
    fileName: file.name,
    size: file.size,
    status: "uploaded"
  });
}
