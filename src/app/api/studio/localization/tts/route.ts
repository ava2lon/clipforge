import { NextResponse } from "next/server";
import { requireUser, unauthorized, upstreamError, parseBody } from "../_shared";
import { synthesizeStudioSpeech } from "@/services/ava2lon-studio";
import { normalizeLanguageCode } from "@/lib/localization/policy";

export async function POST(request: Request) {
  const user = await requireUser();
  if (!user) return unauthorized();
  const body = await parseBody(request);
  if (!body) return NextResponse.json({ error: "Request body must be valid JSON." }, { status: 400 });
  const text = typeof body.text === "string" ? body.text.trim() : "";
  if (!text || text.length > 1000) return NextResponse.json({ error: "text must be 1 to 1000 characters." }, { status: 422 });
  const language = normalizeLanguageCode(body.language);
  if (!language) return NextResponse.json({ error: "A supported language is required." }, { status: 422 });
  const voice = typeof body.voice === "string" && body.voice.trim() ? body.voice.trim() : undefined;
  try {
    const audio = await synthesizeStudioSpeech(text, language, voice);
    return new NextResponse(Buffer.from(audio), {
      status: 200,
      headers: { "Content-Type": "audio/mpeg", "Cache-Control": "no-store" },
    });
  } catch (error) {
    return upstreamError(error, "Speech synthesis failed.");
  }
}
