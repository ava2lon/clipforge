import { NextResponse } from "next/server";
import { agentErrorResponse, jsonOk, requireAgentUser } from "../_shared";
import { getStudioAgentTemplates } from "@/services/ava2lon-studio";
import { createAdminClient } from "@/lib/supabase/admin";
import { getInstalledPayloads } from "@/lib/marketplace/service";

export async function GET() {
  const auth = await requireAgentUser();
  if (auth instanceof NextResponse) return auth;
  try {
    const base = await getStudioAgentTemplates();
    const templates = [...(base.templates ?? [])];
    // Phase 14: merge installed marketplace agent_workflow payloads as templates.
    // Existing workflow creation + approval-policy validation still govern execution;
    // marketplace payloads cannot set auto-publish approval policies (validated at submission).
    try {
      const admin = createAdminClient();
      const installed = await getInstalledPayloads(admin, { userId: auth.userId, categories: ["agent_workflow"] });
      for (const item of installed) {
        templates.push({
          id: `marketplace:${item.resource_id}`,
          label: `${String(item.name ?? "Marketplace workflow")} (marketplace v${String(item.version ?? "")})`,
          config: (item.payload ?? {}) as Record<string, unknown>,
        } as any);
      }
    } catch (error) {
      console.error("Marketplace agent templates unavailable:", error instanceof Error ? error.message : "unknown");
    }
    return jsonOk({ templates });
  } catch (error) {
    return agentErrorResponse(error, "Could not load workflow templates.");
  }
}
