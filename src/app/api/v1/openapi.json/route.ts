import { NextResponse } from "next/server";
import { API_VERSION, EVENT_TYPES } from "@/lib/developer/policy";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

type Op = { summary: string; parameters?: unknown[]; requestBody?: unknown; responses: Record<string, { description: string }> };

function op(summary: string, codes: string[], extra: Partial<Op> = {}): Op {
  const responses: Op["responses"] = {};
  for (const code of codes) responses[code] = { description: code === "200" ? "OK" : "See error envelope" };
  return { summary, responses, ...extra };
}

function idParam(name: string) {
  return [{ name, in: "path", required: true, schema: { type: "string" } }];
}

/** OpenAPI document describing ONLY implemented /api/v1 operations. */
export async function GET() {
  const doc = {
    openapi: "3.1.0",
    info: {
      title: "ClipForge Public API",
      version: API_VERSION,
      description: "Versioned developer API over the existing ClipForge pipeline. Video processing/rendering/publishing are asynchronous. Authenticate with a developer API key (Authorization: Bearer cf_live_... or X-API-Key). Errors use the documented envelope with a correlation_id.",
    },
    servers: [{ url: "/api/v1" }],
    security: [{ ApiKeyAuth: [] }],
    components: {
      securitySchemes: {
        ApiKeyAuth: { type: "apiKey", in: "header", name: "Authorization", description: "Bearer cf_live_... (or X-API-Key header)" },
      },
      schemas: {
        Error: {
          type: "object",
          properties: {
            error: {
              type: "object",
              required: ["code", "message", "correlation_id"],
              properties: {
                code: { type: "string", enum: ["unauthorized", "insufficient_scope", "forbidden", "not_found", "validation_error", "conflict", "rate_limited", "quota_exceeded", "migration_pending", "upstream_unavailable", "internal_error"] },
                message: { type: "string" },
                correlation_id: { type: "string" },
                retryable: { type: "boolean" },
              },
            },
          },
        },
        Job: {
          type: "object",
          properties: {
            id: { type: "string", format: "uuid" },
            project_id: { type: "string", format: "uuid" },
            status: { type: "string" },
            progress: { type: ["number", "null"] },
            stage: { type: ["string", "null"] },
            worker_job_id: { type: ["string", "null"] },
          },
        },
        DeveloperEvent: {
          type: "object",
          properties: {
            id: { type: "string" },
            type: { type: "string", enum: [...EVENT_TYPES] },
            api_version: { type: "string" },
            timestamp: { type: "string", format: "date-time" },
            workspace_id: { type: ["string", "null"] },
            project_id: { type: ["string", "null"] },
            status: { type: ["string", "null"] },
            correlation_id: { type: ["string", "null"] },
            data: { type: "object" },
          },
        },
      },
    },
    paths: {
      "/projects": {
        get: op("List projects", ["200", "429"]),
        post: op("Create project", ["201"], {
          requestBody: { content: { "application/json": { schema: { type: "object", required: ["title"], properties: { title: { type: "string" }, workspace_id: { type: "string", format: "uuid" } } } } } },
        }),
      },
      "/projects/{id}": { get: op("Get project", ["200", "404"], { parameters: idParam("id") }) },
      "/sources": {
        get: op("Project source state (?project_id=)", ["200"]),
        post: op("Validate + register a public HTTPS source URL", ["201"]),
      },
      "/sources/upload-url": { post: op("Signed upload URL for a project source video", ["201"]) },
      "/jobs": {
        get: op("List jobs", ["200"]),
        post: op("Submit clipping job (async, idempotent via Idempotency-Key header)", ["202", "402"], {
          parameters: [{ name: "Idempotency-Key", in: "header", schema: { type: "string" } }],
        }),
      },
      "/jobs/{id}": { get: op("Get job status (syncs worker state)", ["200", "404"], { parameters: idParam("id") }) },
      "/jobs/{id}/clips": { get: op("List generated clips with scores/metadata", ["200", "409"], { parameters: idParam("id") }) },
      "/jobs/{id}/clips/{filename}": { get: op("Stream clip MP4 (Range supported)", ["200"], { parameters: [...idParam("id"), ...idParam("filename")] }) },
      "/jobs/{id}/clips/{filename}/metadata": {
        get: op("Clip metadata", ["200"], { parameters: [...idParam("id"), ...idParam("filename")] }),
        post: op("Regenerate clip metadata without rerunning analysis", ["200"], { parameters: [...idParam("id"), ...idParam("filename")] }),
      },
      "/renders": { post: op("Save edit settings and start render (async)", ["202"]) },
      "/renders/{jobId}/{editId}": { get: op("Render status", ["200", "404"], { parameters: [...idParam("jobId"), ...idParam("editId")] }) },
      "/renders/{jobId}/{editId}/download": { get: op("Download rendered MP4", ["200", "409"], { parameters: [...idParam("jobId"), ...idParam("editId")] }) },
      "/exports": { get: op("List exports for a job (?job_id=)", ["200"]) },
      "/exports/{jobId}/{editId}": { get: op("Export metadata", ["200", "404"], { parameters: [...idParam("jobId"), ...idParam("editId")] }) },
      "/studio/capabilities": { get: op("Studio capabilities for API clients", ["200"]) },
      "/publishing/posts": {
        get: op("List publish posts", ["200"]),
        post: op("Create draft/scheduled publish post (never publishes immediately)", ["201"]),
      },
      "/publishing/posts/{id}": {
        get: op("Get post", ["200", "404"], { parameters: idParam("id") }),
        post: op("Action: publish|cancel|retry", ["200"], { parameters: idParam("id") }),
      },
      "/analytics": { get: op("Stored-record analytics overview (no fabricated metrics)", ["200"]) },
      "/workspaces": { get: op("List accessible workspaces", ["200"]) },
      "/workspaces/{id}/projects": { get: op("List workspace projects", ["200"], { parameters: idParam("id") }) },
      "/webhooks": {
        get: op("List webhook endpoints", ["200"]),
        post: op("Create webhook endpoint (secret returned once)", ["201"]),
      },
      "/webhooks/{id}": {
        get: op("Get endpoint", ["200", "404"], { parameters: idParam("id") }),
        delete: op("Disable endpoint", ["200"], { parameters: idParam("id") }),
        post: op("Action: rotate_secret|test", ["200"], { parameters: idParam("id") }),
      },
      "/webhook-deliveries": { get: op("Delivery history", ["200"]) },
      "/webhook-deliveries/{id}/redeliver": { post: op("Manually redeliver a failed/dead delivery", ["202"], { parameters: idParam("id") }) },
      "/events": { get: op("Pollable event feed", ["200"]) },
      "/usage": { get: op("API usage summary for this key", ["200"]) },
      "/subscription": { get: op("Current subscription, plan, usage and provider status for this key scope", ["200", "503"]) },
      "/subscription/checkout": { post: op("Start provider checkout for a plan (execute scope; prices are server-side only)", ["201", "402", "503"]) },
      "/entitlements": { get: op("Resolved plan entitlements and credit balance", ["200", "503"]) },
      "/invoices": { get: op("Billing invoices for this key scope", ["200", "503"]) },
      "/marketplace/resources": {
        get: op("List published marketplace resources (search, category, tag, pricing, sort, pagination)", ["200", "400", "429"]),
        post: op("Submit a marketplace resource (creator profile required) or {action:\"version\"} to submit a payload version for moderation (execute scope)", ["201", "400", "403", "409", "429"], { requestBody: { content: { "application/json": { schema: { type: "object", properties: { slug: { type: "string" }, name: { type: "string" }, description: { type: "string" }, category: { type: "string" }, tags: { type: "array", items: { type: "string" } }, pricing_model: { type: "string", enum: ["free", "one_time", "subscription_included"] }, price_minor: { type: ["integer", "null"] }, currency: { type: "string" }, license: { type: "string" }, attestation: { type: "boolean" }, action: { type: "string", enum: ["version"] }, resource_id: { type: "string" }, version: { type: "string" }, payload: { type: "object" }, changelog: { type: "string" } } } } } } }),
      },
      "/marketplace/resources/{id}": { get: op("Marketplace resource detail by id or slug (metadata only; payload requires entitlement)", ["200", "404"], { parameters: idParam("id") }) },
      "/marketplace/resources/{id}/versions": { get: op("Published resource versions (metadata + compatibility, no payload)", ["200", "404"], { parameters: idParam("id") }) },
      "/marketplace/resources/{id}/install": { post: op("Install a resource version into this key scope (idempotent; 402 when purchase/subscription required)", ["201", "402", "404"], { parameters: idParam("id") }) },
      "/marketplace/installations": { get: op("Installed resources for this key scope with update availability", ["200", "429"]) },
    },
  };
  return NextResponse.json(doc, { headers: { "Cache-Control": "public, max-age=300" } });
}
