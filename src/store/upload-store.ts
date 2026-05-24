"use client";

import { create } from "zustand";
import type { ProjectStatus } from "@/types/database";

type UploadState = {
  fileName: string | null;
  uploadProgress: number;
  jobProgress: number;
  jobStatus: ProjectStatus;
  setFile: (fileName: string) => void;
  setUploadProgress: (progress: number) => void;
  setJobProgress: (progress: number, status: ProjectStatus) => void;
  reset: () => void;
};

export const useUploadStore = create<UploadState>((set) => ({
  fileName: null,
  uploadProgress: 0,
  jobProgress: 0,
  jobStatus: "queued",
  setFile: (fileName) => set({ fileName, uploadProgress: 0, jobProgress: 0 }),
  setUploadProgress: (uploadProgress) => set({ uploadProgress }),
  setJobProgress: (jobProgress, jobStatus) => set({ jobProgress, jobStatus }),
  reset: () =>
    set({
      fileName: null,
      uploadProgress: 0,
      jobProgress: 0,
      jobStatus: "queued"
    })
}));
