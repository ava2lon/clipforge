import { expect, test } from "@playwright/test";
import { logServerEvent } from "../src/lib/server/observability";

test("structured server events include correlation metadata without exception contents", () => {
  const original = console.error;
  let output = "";
  console.error = (...args: unknown[]) => { output = String(args[1]); };
  try {
    logServerEvent("error", "studio.upstream_request_failed", {
      route: "/status/:id",
      method: "GET",
      status: 503,
      durationMs: 123.4,
      attempt: 3,
      error: new Error("sensitive URL https://private.example/video?token=secret"),
    });
  } finally {
    console.error = original;
  }

  const record = JSON.parse(output) as Record<string, unknown>;
  expect(record.event).toBe("studio.upstream_request_failed");
  expect(record.service).toBe("clipforge-web");
  expect(record.route).toBe("/status/:id");
  expect(record.method).toBe("GET");
  expect(record.status).toBe(503);
  expect(record.duration_ms).toBe(123);
  expect(record.attempt).toBe(3);
  expect(record.request_id).toMatch(/^[0-9a-f-]{36}$/i);
  expect(record.error_name).toBe("Error");
  expect(output).not.toContain("private.example");
  expect(output).not.toContain("token=secret");
  expect(output).not.toContain("sensitive URL");
});
