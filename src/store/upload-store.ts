"use client";

import { create } from "zustand";
import { devtools } from "zustand/middleware";
import type { ProjectStatus } from "@/types/database";

// Detailed interface tracking active pipeline states for a single task context
export interface ActiveJobMetadata {
  jobId: string;
  projectId: string;
  fileName: string | null;
  uploadProgress: number;
  jobProgress: number;
  jobStatus: ProjectStatus;
  currentStage: string;
  etaSeconds: number | null;
  error: string | null;
}

interface UploadStoreState {
  // Keyed record map that keeps parallel processing jobs strictly isolated from one another
  activeJobs: Record<string, ActiveJobMetadata>;
  
  // High-level focus pointer to sync the main monitor module with a single active job item
  primaryActiveJobId: string | null;
  
  // Execution Actions Matrix
  initializeJob: (jobId: string, projectId: string, fileName: string) => void;
  setUploadProgress: (jobId: string, progress: number) => void;
  setJobProgress: (jobId: string, progress: number, status: ProjectStatus, stage?: string, eta?: number | null) => void;
  setJobError: (jobId: string, errorString: string | null) => void;
  setPrimaryActiveJob: (jobId: string | null) => void;
  clearJob: (jobId: string) => void;
  resetAll: () => void;
}

// Order matrix used to validate state progressions and prevent out-of-order state overwrites
const STATUS_WEIGHTS: Record<ProjectStatus, number> = {
  "queued": 1,
  "transcribing": 2,
  "detecting_highlights": 3,
  "rendering": 4,
  "completed": 5,
  "failed": 5
};

export const useUploadStore = create<UploadStoreState>()(
  devtools(
    (set) => ({
      activeJobs: {},
      primaryActiveJobId: null,

      /**
       * Safely registers a fresh asset ingestion worker context inside the store tracking tree.
       */
      initializeJob: (jobId, projectId, fileName) =>
        set((state) => ({
          primaryActiveJobId: jobId, // Shift viewport focus automatically to the new job
          activeJobs: {
            ...state.activeJobs,
            [jobId]: {
              jobId,
              projectId,
              fileName,
              uploadProgress: 0,
              jobProgress: 0,
              jobStatus: "queued",
              currentStage: "Initializing network upload stream...",
              etaSeconds: null,
              error: null,
            },
          },
        }), false, "upload/initializeJob"),

      /**
       * Updates the file chunk upload progression metrics.
       */
      setUploadProgress: (jobId, uploadProgress) =>
        set((state) => {
          const targetJob = state.activeJobs[jobId];
          if (!targetJob) return {};

          return {
            activeJobs: {
              ...state.activeJobs,
              [jobId]: {
                ...targetJob,
                uploadProgress: Math.min(100, Math.max(0, uploadProgress)),
                currentStage: uploadProgress < 100 ? "Uploading media asset..." : "Asset cached. Awaiting worker ingestion...",
              },
            },
          };
        }, false, "upload/setUploadProgress"),

      /**
       * Commits upstream telemetry reports straight into the matching job dictionary container.
       * Features status weight guards to block out-of-order state rollbacks.
       */
      setJobProgress: (jobId, jobProgress, jobStatus, stage, eta = null) =>
        set((state) => {
          const targetJob = state.activeJobs[jobId];
          if (!targetJob) return {};

          // Structural Guard: Block out-of-order updates from overriding advanced statuses
          const currentWeight = STATUS_WEIGHTS[targetJob.jobStatus] || 0;
          const incomingWeight = STATUS_WEIGHTS[jobStatus] || 0;
          if (incomingWeight < currentWeight) {
            return {}; // Drop stale network packet frames silently
          }

          return {
            activeJobs: {
              ...state.activeJobs,
              [jobId]: {
                ...targetJob,
                jobProgress: Math.min(100, Math.max(0, jobProgress)),
                jobStatus,
                currentStage: stage || targetJob.currentStage,
                etaSeconds: eta,
                // Automatically strip out historical errors if the status moves back into a valid running track
                error: jobStatus === "failed" ? targetJob.error : null,
              },
            },
          };
        }, false, "upload/setJobProgress"),

      /**
       * Injects explicit error messages onto a targeting job map descriptor slot.
       */
      setJobError: (jobId, errorString) =>
        set((state) => {
          const targetJob = state.activeJobs[jobId];
          if (!targetJob) return {};

          return {
            activeJobs: {
              ...state.activeJobs,
              [jobId]: {
                ...targetJob,
                jobStatus: errorString ? "failed" : targetJob.jobStatus,
                error: errorString,
              },
            },
          };
        }, false, "upload/setJobError"),

      /**
       * Safely routes active viewport focus anchors across various background jobs.
       */
      setPrimaryActiveJob: (jobId) => 
        set({ primaryActiveJobId: jobId }, false, "upload/setPrimaryActiveJob"),

      /**
       * Prunes a tracking record key out of active memory frames once the item has been discarded.
       */
      clearJob: (jobId) =>
        set((state) => {
          const { [jobId]: _, ...remainingJobs } = state.activeJobs;
          return {
            activeJobs: remainingJobs,
            primaryActiveJobId: state.primaryActiveJobId === jobId ? Object.keys(remainingJobs)[0] || null : state.primaryActiveJobId,
          };
        }, false, "upload/clearJob"),

      /**
       * Total memory flush command. Clears out all telemetry keys completely.
       */
      resetAll: () =>
        set({
          activeJobs: {},
          primaryActiveJobId: null,
        }, false, "upload/resetAll"),
    })
  )
);
