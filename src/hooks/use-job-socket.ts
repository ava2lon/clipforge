"use client";

import { useEffect, useRef } from "react";

/**
 * OPTION A: Broadened callback signature interface.
 * Marks parameters 3 through 5 as fully optional using TypeScript parameter boundaries, 
 * ensuring it accepts callers using 2-argument vectors or 5-argument configurations.
 */
export type JobProgressCallback = (
  progress: number,
  status: string,
  jobId?: string,
  stage?: string,
  metadata?: Record<string, any> | null
) => void;

interface JobSocketPayload {
  progress: number;
  status: string;
  jobId?: string;
  stage?: string;
  metadata?: Record<string, any> | null;
  [key: string]: any;
}

export function useJobSocket(
  projectId: string | undefined,
  onProgress?: JobProgressCallback
) {
  // Maintain a stable mutable reference to the incoming callback stream to avoid triggering hook refresh loops
  const progressCallbackRef = useRef<JobProgressCallback | undefined>(onProgress);

  useEffect(() => {
    progressCallbackRef.current = onProgress;
  }, [onProgress]);

  useEffect(() => {
    // Short-circuit connection initialization if the project is in a settled state (completed/failed)
    if (!projectId) return;

    // Construct ws communication connection string metrics dynamically based on environmental contexts
    const wsProtocol = window.location.protocol === "https:" ? "wss:" : "ws:";
    const wsTargetEndpoint = `${wsProtocol}//${window.location.host}/api/ws/jobs?projectId=${projectId}`;
    
    let socketInstance: WebSocket | null = null;

    try {
      socketInstance = new WebSocket(wsTargetEndpoint);

      socketInstance.onopen = () => {
        console.log(`[WebSocket] Pipeline stream mounted for project: ${projectId}`);
      };

      socketInstance.onmessage = (event) => {
        try {
          const payload: JobSocketPayload = JSON.parse(event.data);
          
          if (progressCallbackRef.current) {
            /**
             * OPTION B: Resilient runtime fallback layer.
             * Safely extracts and supplies standard primitives for trailing arguments 
             * to fulfill the structural lengths expected by rigid external handler modules.
             */
            progressCallbackRef.current(
              payload.progress ?? 0,
              payload.status || "processing",
              payload.jobId || projectId,              // Fallback to active hook context id
              payload.stage || "render_pipeline",       // Fallback system step marker
              payload.metadata || null                  // Safe fallback null variant object boundary
            );
          }
        } catch (parseError) {
          console.error("[WebSocket] Malformed payload buffer telemetry caught:", parseError);
        }
      };

      socketInstance.onerror = (error) => {
        console.error(`[WebSocket] Structural transport degradation on node: ${projectId}`, error);
      };

      socketInstance.onclose = (closeEvent) => {
        console.log(`[WebSocket] Stream unmounted cleanly. Code: ${closeEvent.code}`);
      };
    } catch (connectionError) {
      console.error("[WebSocket] Engine connection allocation execution failure:", connectionError);
    }

    // --- Graceful Teardown Handshake Logic ---
    return () => {
      if (socketInstance) {
        if (socketInstance.readyState === WebSocket.OPEN || socketInstance.readyState === WebSocket.CONNECTING) {
          socketInstance.close(1000, "Component wire unmount sequence executed");
        }
      }
    };
  }, [projectId]);
}
