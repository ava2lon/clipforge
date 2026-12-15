import { NextResponse } from "next/server";
import { requireUser, unauthorized, upstreamError, parseBody } from "../_shared";
import { translateStudioTexts } from "@/services/ava2lon-studio";
import { normalizeLanguageCode } from "@/lib/localization/policy";

export async function POST(request: Request) {
  const user = await requireUser();
  if (!user) return unauthorized();
  const body = await parseBody(request);
  if (!body) return NextResponse.json({ error: "Request body must be valid JSON." }, { status: 400 });
  const texts = Array.isArray(body.texts) ? body.texts.filter((v: unknown) => typeof v === "string") : [];
  if (!texts.length || texts.length > 200 || texts.some((v: string) => v.length > 2000)) {
    return NextResponse.json({ error: "texts must be 1 to 200 strings of at most 2000 characters." }, { status: 422 });
  }
  const target = normalizeLanguageCode(body.targetLanguage ?? body.target_language);
  if (!target) return NextResponse.json({ error: "A supported targetLanguage is required." }, { status: 422 });
  const rawSource = typeof (body.sourceLanguage ?? body.source_language) === "string" ? String(body.sourceLanguage ?? body.source_language) : "auto";
  const source = rawSource.trim().toLowerCase() === "auto" ? "auto" : normalizeLanguageCode(rawSource);
  if (!source) return NextResponse.json({ error: "Unsupported sourceLanguage." }, { status: 422 });
  const glossary = body.glossary && typeof body.glossary === "object" && !Array.isArray(body.glossary)
    ? Object.fromEntries(Object.entries(body.glossary as Record<string, unknown>).slice(0, 100).map(([k, v]) => [k.slice(0, 80), String(v).slice(0, 200)]))
    : undefined;
  try {
    const result = await translateStudioTexts(texts, source, target, glossary);
    return NextResponse.json(result);
  } catch (error) {
    return upstreamError(error, "Translation failed.");
  }
}
