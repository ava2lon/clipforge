import { expect, test } from "@playwright/test";
import { getStudioRetryDelayMs, shouldRetryStudioRequest, waitForStudioRetry } from "../src/services/studio-request-policy";

test.describe("Studio API retry policy", () => {
  test("retries only safe GET requests for transient upstream statuses", () => {
    for (const status of [408, 425, 429, 500, 502, 503, 504]) {
      expect(shouldRetryStudioRequest("GET", status)).toBe(true);
      expect(shouldRetryStudioRequest("POST", status)).toBe(false);
    }
  });

  test("does not retry permanent client or auth failures", () => {
    for (const status of [400, 401, 403, 404, 409, 422]) {
      expect(shouldRetryStudioRequest("GET", status)).toBe(false);
    }
  });

  test("uses bounded exponential backoff", () => {
    expect(getStudioRetryDelayMs(null, 1)).toBe(250);
    expect(getStudioRetryDelayMs(null, 2)).toBe(500);
    expect(getStudioRetryDelayMs(null, 3)).toBe(1_000);
    expect(getStudioRetryDelayMs(null, 10)).toBe(2_000);
  });

  test("honours Retry-After but caps the wait at two seconds", () => {
    const now = 1_800_000_000_000;
    expect(getStudioRetryDelayMs("1", 1, now)).toBe(1_000);
    expect(getStudioRetryDelayMs("30", 1, now)).toBe(2_000);
    expect(getStudioRetryDelayMs("invalid", 1, now)).toBe(250);
  });

  test("aborts a pending retry delay when the client disconnects", async () => {
    const controller = new AbortController();
    const pending = waitForStudioRetry(5_000, controller.signal);
    controller.abort();
    await expect(pending).rejects.toMatchObject({ name: "AbortError" });
  });

  test("rejects immediately when the caller is already disconnected", async () => {
    const controller = new AbortController();
    controller.abort();
    await expect(waitForStudioRetry(1_000, controller.signal)).rejects.toMatchObject({ name: "AbortError" });
  });
});
