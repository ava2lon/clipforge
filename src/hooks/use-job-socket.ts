"use client";

import { useEffect, useRef } from "react";
import { io, Socket } from "socket.io-client";
import { useUploadStore } from "@/store/upload-store";
import type { ProjectStatus } from "@/types/database";

// Strict contract interface mapping incoming telemetry broadcast objects
interface JobProgressPayload {
  jobId: string;
  progress: number;
  status: ProjectStatus;
  currentStage: string;
  etaSeconds: number | null;
}

export function useJobSocket(jobId?: string) {
  // Extract state actions cleanly
  const setJobProgress = useUploadStore((state) => state.setJobProgress);
  
  // Persist the socket instance and current callback refs across re-renders to prevent connection loops
  const socketRef = useRef<Socket | null>(null);
  const progressCallbackRef = useRef(setJobProgress);

  // Synchronize the current state callback layout without breaking the hook dependency tree
  useEffect(() => {
    progressCallbackRef.current = setJobProgress;
  }, [setJobProgress]);

  useEffect(() => {
    // Structural boundary gate check
    if (!jobId) return;

    const socketUrl = process.env.NEXT_PUBLIC_SOCKET_URL ?? "http://localhost:8000";

    // Initialize socket connection using highly robust production-grade transport flags
    const socket = io(socketUrl, {
      transports: ["websocket"],
      autoConnect: true,
      reconnection: true,
      reconnectionAttempts: 10,     // Finite retry budget ceiling before surfacing fallback alerts
      reconnectionDelay: 2000,      // Exponential backoff baseline
      reconnectionDelayMax: 10000,
      timeout: 20000,               // 20-second active connection timeout threshold
    });

    socketRef.current = socket;

    // --- Life-cycle Connection Event Management Array ---
    socket.on("connect", () => {
      // Allocate the client session into a dedicated, isolated redis-backed worker cluster room
      socket.emit("job:subscribe", { jobId });
    });

    socket.on("connect_error", (error) => {
      console.error(`[WebSocket Connection Error] Job Stream Engine ID: ${jobId}:`, error.message);
    });

    socket.on("disconnect", (reason) => {
      if (reason === "io server disconnect") {
        // Explicitly re-kickstart connection loop if the server forced a resource-clearing drop
        socket.connect();
      }
    });

    // --- Telemetry Parsing Channel Ingestion Listener ---
    socket.on("job:progress", (payload: JobProgressPayload) => {
      // Direct asset match validation step to protect against cross-room payload leakage
      if (payload.jobId !== jobId) return;

      // De-serialize parameters downward straight into the zustand atomic execution pipeline
      progressCallbackRef.current(payload.progress, payload.status);
    });

    // --- Graceful Teardown Teardown Handshake Logic ---
    return () => {
      if (socket) {
        // Inform the background Redis mesh adapter to safely prune this connection pointer out of the room block
        socket.emit("job:unsubscribe", { jobId });
        
        // Remove individual listener signatures to prevent memory leaks inside unmounted elements
        socket.off("connect");
        socket.off("connect_error");
        socket.off("disconnect");
        socket.off("job:progress");
        
        socket.disconnect();
        socketRef.current = null;
      }
    };
  }, [jobId]); // Safely stripped setJobProgress out of dependencies, terminating the re-connection thrash loops
}
