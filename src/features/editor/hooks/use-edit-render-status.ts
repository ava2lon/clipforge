import { useEffect, useState } from "react";
import type { EditState } from "../types";

const TERMINAL_STATES = new Set<EditState["state"]>(["SAVED", "COMPLETED", "FAILED"]);
const RETRYABLE_STATUS = new Set([408, 425, 429, 500, 502, 503, 504]);
const REQUEST_TIMEOUT_MS = 20_000;
const MAX_OBSERVATION_MS = 45 * 60 * 1000;

function retryAfterMilliseconds(value: string | null): number | null {
  if (!value) return null;
  const seconds = Number(value);
  if (Number.isFinite(seconds) && seconds >= 0) return Math.min(60_000, seconds * 1000);
  const timestamp = Date.parse(value);
  return Number.isFinite(timestamp) ? Math.max(0, Math.min(60_000, timestamp - Date.now())) : null;
}

type Options = {
  jobId: string;
  editState: EditState | null;
  onUpdate: (state: EditState) => void;
};

/**
 * Bounded render-status polling. Retries transient transport/server failures,
 * honors Retry-After, and aborts both requests and scheduled work on teardown.
 */
export function useEditRenderStatus({ jobId, editState, onUpdate }: Options): string | null {
  const [pollingError, setPollingError] = useState<string | null>(null);

  useEffect(() => {
    if (!editState || !["QUEUED", "RUNNING"].includes(editState.state)) return;

    let active = true;
    let timer: ReturnType<typeof setTimeout> | undefined;
    let controller: AbortController | undefined;
    const startedAt = Date.now();
    let delay = 2_500;

    const schedule = (waitMs: number) => {
      if (!active) return;
      timer = setTimeout(() => void poll(), waitMs);
    };

    const poll = async () => {
      if (!active) return;
      if (Date.now() - startedAt >= MAX_OBSERVATION_MS) {
        setPollingError("Render status checks paused after 45 minutes. Reopen the editor to resume checking.");
        return;
      }

      controller = new AbortController();
      const requestController = controller;
      const timeout = setTimeout(() => requestController.abort(), REQUEST_TIMEOUT_MS);
      try {
        const response = await fetch(
          `/api/studio/jobs/${encodeURIComponent(jobId)}/edits/${encodeURIComponent(editState.edit_id)}`,
          { cache: "no-store", signal: requestController.signal },
        );
        if (!active) return;

        if (!response.ok) {
          const retryable = RETRYABLE_STATUS.has(response.status);
          if (!retryable) {
            const payload = await response.json().catch(() => ({}));
            setPollingError(typeof payload.error === "string" ? payload.error : `Render status request failed (HTTP ${response.status}).`);
            return;
          }
          const retryAfter = retryAfterMilliseconds(response.headers.get("Retry-After"));
          schedule(retryAfter ?? delay);
          delay = Math.min(15_000, Math.round(delay * 1.6));
          return;
        }

        const payload = await response.json() as EditState;
        if (!active) return;
        onUpdate(payload);
        setPollingError(null);
        if (TERMINAL_STATES.has(payload.state)) return;
        delay = 2_500;
        schedule(delay);
      } catch (cause) {
        if (!active) return;
        const message = cause instanceof Error ? cause.message : "Render status request failed.";
        if (requestController.signal.aborted && message.toLowerCase().includes("abort")) {
          setPollingError("Render status request timed out; retrying.");
        } else {
          setPollingError("A temporary error prevented checking render status; retrying.");
        }
        schedule(delay);
        delay = Math.min(15_000, Math.round(delay * 1.6));
      } finally {
        clearTimeout(timeout);
      }
    };

    setPollingError(null);
    void poll();

    return () => {
      active = false;
      if (timer) clearTimeout(timer);
      controller?.abort();
    };
  }, [jobId, editState?.edit_id, editState?.state, onUpdate]);

  return pollingError;
}
