"use client";

import { useEffect } from "react";
import { io } from "socket.io-client";
import { useUploadStore } from "@/store/upload-store";
import type { ProjectStatus } from "@/types/database";

export function useJobSocket(jobId?: string) {
  const setJobProgress = useUploadStore((state) => state.setJobProgress);

  useEffect(() => {
    if (!jobId) {
      return;
    }

    const socket = io(process.env.NEXT_PUBLIC_SOCKET_URL ?? "http://localhost:8000", {
      transports: ["websocket"]
    });

    socket.emit("job:subscribe", { jobId });
    socket.on(
      "job:progress",
      (payload: { progress: number; status: ProjectStatus }) => {
        setJobProgress(payload.progress, payload.status);
      }
    );

    return () => {
      socket.disconnect();
    };
  }, [jobId, setJobProgress]);
}
