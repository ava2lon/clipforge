const UUID_PATTERN = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;
const SOURCE_FILENAME_PATTERN = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}\.(mp4|mov|mkv|webm)$/i;

const ACTIVE_PROJECT_STATES = new Set([
  "processing",
  "transcribing",
  "detecting_highlights",
  "rendering",
]);

export function isValidSourceStoragePath(
  storagePath: string,
  userId: string,
  projectId: string,
): boolean {
  if (!UUID_PATTERN.test(userId) || !UUID_PATTERN.test(projectId)) return false;
  const segments = storagePath.split("/");
  return segments.length === 3
    && segments[0] === userId
    && segments[1] === projectId
    && SOURCE_FILENAME_PATTERN.test(segments[2]);
}

export type UploadFinalizeDecision = "already_attached" | "project_busy" | "attach";

export function resolveUploadFinalizeDecision(input: {
  currentStoragePath: string | null;
  currentStatus: string | null;
  requestedStoragePath: string;
}): UploadFinalizeDecision {
  if (input.currentStoragePath === input.requestedStoragePath) return "already_attached";
  if (input.currentStatus && ACTIVE_PROJECT_STATES.has(input.currentStatus)) return "project_busy";
  return "attach";
}

export function shouldRetryUploadFinalize(status: number, code?: string): boolean {
  return code === "UPLOAD_NOT_VISIBLE"
    || [408, 425, 429, 500, 502, 503, 504].includes(status);
}
