import { NextResponse } from "next/server";
import { requireUser, unauthorized, upstreamError } from "../_shared";
import { getStudioLocalizationCapabilities } from "@/services/ava2lon-studio";

export async function GET() {
  const user = await requireUser();
  if (!user) return unauthorized();
  try {
    const capabilities = await getStudioLocalizationCapabilities();
    return NextResponse.json(capabilities);
  } catch (error) {
    return upstreamError(error, "Localization capabilities are unavailable.");
  }
}
