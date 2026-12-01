import { randomUUID } from "node:crypto";

type LogLevel = "info" | "warn" | "error";

interface ServerEventContext {
  route: string;
  method?: string;
  requestId?: string;
  status?: number;
  durationMs?: number;
  delayMs?: number;
  attempt?: number;
  reason?: string;
  error?: unknown;
}

function safeErrorName(error: unknown): string | undefined {
  if (!(error instanceof Error)) return error === undefined ? undefined : "UnknownError";
  return /^[A-Za-z][A-Za-z0-9]{0,63}$/.test(error.name) ? error.name : "Error";
}

/**
 * Emits allowlisted operational metadata only. Never pass request bodies,
 * headers, URLs, user identifiers, tokens, or raw exception messages here.
 */
export function logServerEvent(
  level: LogLevel,
  event: string,
  context: ServerEventContext,
): void {
  const record = {
    timestamp: new Date().toISOString(),
    event,
    service: "clipforge-web",
    request_id: context.requestId ?? randomUUID(),
    route: context.route,
    ...(context.method ? { method: context.method.toUpperCase() } : {}),
    ...(Number.isInteger(context.status) ? { status: context.status } : {}),
    ...(Number.isFinite(context.durationMs) ? { duration_ms: Math.max(0, Math.round(context.durationMs!)) } : {}),
    ...(Number.isFinite(context.delayMs) ? { delay_ms: Math.max(0, Math.round(context.delayMs!)) } : {}),
    ...(Number.isInteger(context.attempt) ? { attempt: context.attempt } : {}),
    ...(context.reason && /^[a-z_]{1,40}$/.test(context.reason) ? { reason: context.reason } : {}),
    ...(safeErrorName(context.error) ? { error_name: safeErrorName(context.error) } : {}),
  };

  const serialized = JSON.stringify(record);
  if (level === "error") console.error("[clipforge]", serialized);
  else if (level === "warn") console.warn("[clipforge]", serialized);
  else console.info("[clipforge]", serialized);
}
