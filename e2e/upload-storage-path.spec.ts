import { expect, test } from "@playwright/test";
import {
  isValidSourceStoragePath,
  resolveUploadFinalizeDecision,
  shouldRetryUploadFinalize,
} from "../src/lib/upload-storage-path";

const userId = "123e4567-e89b-42d3-a456-426614174000";
const projectId = "123e4567-e89b-42d3-a456-426614174001";
const fileId = "123e4567-e89b-42d3-a456-426614174002";

test.describe("source upload finalization policy", () => {
  test("accepts only exact owner/project source paths", () => {
    expect(isValidSourceStoragePath(`${userId}/${projectId}/${fileId}.mp4`, userId, projectId)).toBe(true);
    expect(isValidSourceStoragePath(`${userId}/${projectId}/${fileId}.webm`, userId, projectId)).toBe(true);
    expect(isValidSourceStoragePath(`${userId}/${projectId}/broll/${fileId}.mp4`, userId, projectId)).toBe(false);
    expect(isValidSourceStoragePath(`${userId}/${projectId}/../${fileId}.mp4`, userId, projectId)).toBe(false);
    expect(isValidSourceStoragePath(`other-user/${projectId}/${fileId}.mp4`, userId, projectId)).toBe(false);
    expect(isValidSourceStoragePath(`${userId}/other-project/${fileId}.mp4`, userId, projectId)).toBe(false);
    expect(isValidSourceStoragePath(`${userId}/${projectId}/${fileId}.svg`, userId, projectId)).toBe(false);
  });

  test("makes same-path finalization idempotent without resetting job state", () => {
    expect(resolveUploadFinalizeDecision({
      currentStoragePath: "same/path.mp4",
      currentStatus: "rendering",
      requestedStoragePath: "same/path.mp4",
    })).toBe("already_attached");
  });

  test("prevents replacing the source while a project is actively processing", () => {
    expect(resolveUploadFinalizeDecision({
      currentStoragePath: "old/path.mp4",
      currentStatus: "processing",
      requestedStoragePath: "new/path.mp4",
    })).toBe("project_busy");
  });

  test("allows a new source for idle or terminal projects", () => {
    for (const status of ["queued", "completed", "failed", null]) {
      expect(resolveUploadFinalizeDecision({
        currentStoragePath: "old/path.mp4",
        currentStatus: status,
        requestedStoragePath: "new/path.mp4",
      })).toBe("attach");
    }
  });

  test("retries only explicitly retryable finalization failures", () => {
    expect(shouldRetryUploadFinalize(409, "UPLOAD_NOT_VISIBLE")).toBe(true);
    expect(shouldRetryUploadFinalize(503)).toBe(true);
    expect(shouldRetryUploadFinalize(409, "PROJECT_BUSY")).toBe(false);
    expect(shouldRetryUploadFinalize(400, "INVALID_PATH")).toBe(false);
  });
});
