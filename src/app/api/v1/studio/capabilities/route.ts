import { authenticateDeveloperRequest, respond, v1Error, v1Json } from "@/lib/developer/auth";
import { getStudioAgentTemplates } from "@/services/ava2lon-studio";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

/** Worker capabilities relevant to API clients (agent templates are fetched
 *  live from the existing worker service; media capability detail remains
 *  at the worker's public /capabilities endpoint). */
export async function GET(request: Request) {
  const authn = await authenticateDeveloperRequest(request);
  if ("response" in authn) return authn.response;
  const ctx = authn.ctx;
  const route = "/api/v1/studio/capabilities";
  try {
    const templates = await getStudioAgentTemplates().catch(() => ({ templates: [] as unknown[] }));
    return respond(ctx, request, v1Json(ctx, {
      data: {
        aspect_ratios: ["9:16", "1:1", "16:9"],
        caption_styles: ["karaoke", "bold", "minimal"],
        audiences: ["entrepreneurs", "business_professionals", "students", "creators", "technology", "entertainment"],
        tones: ["informative", "entertaining", "motivational", "neutral"],
        agent_templates: templates.templates ?? [],
        async_model: "Video processing, rendering and publishing are asynchronous. Poll job/render status or subscribe to webhooks.",
      },
    }), route);
  } catch {
    return respond(ctx, request, v1Error(ctx, "upstream_unavailable", "Studio capabilities are temporarily unavailable.", 503), route);
  }
}
