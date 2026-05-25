import { create } from "zustand";

export type ProjectStatus = 
  | "queued" 
  | "processing" 
  | "transcribing" 
  | "detecting_highlights" 
  | "rendering" 
  | "completed" 
  | "failed";

export interface UploadStoreState {
  fileName: string | null;
  filename: string | null; // Multi-variant fallback mapping support
  uploadProgress: number;
  jobProgress: number;
  jobStatus: ProjectStatus;
  error: string | null;
  setUploadProgress: (progress: number) => void;
  setJobProgress: (progress: number) => void;
  updateJobStatus: (status: ProjectStatus) => void;
  resetStore: () => void;
}

/**
 * FIX: Complete status weight tracking matrix sequence.
 * Maps every single type item in the 'ProjectStatus' union explicitly to prevent linter compile flags.
 */
const STATUS_WEIGHTS: Record<ProjectStatus, number> = {
  "queued": 1,
  "processing": 2,          // FIX: Injected missing property assignment node
  "transcribing": 3,
  "detecting_highlights": 4,
  "rendering": 5,
  "completed": 6,
  "failed": 7,
};

/**
 * Validates state updates to enforce a linear pipeline sequence.
 * Blocks delayed async socket frames from overwriting newer local states.
 */
function canTransition(currentStatus: ProjectStatus, nextStatus: ProjectStatus): boolean {
  // Always permit error state drops or forced terminal cancellations
  if (nextStatus === "failed") return true;
  
  const currentWeight = STATUS_WEIGHTS[currentStatus] || 0;
  const nextWeight = STATUS_WEIGHTS[nextStatus] || 0;
  
  return nextWeight >= currentWeight;
}

export const useUploadStore = create<UploadStoreState>((set, get) => ({
  fileName: null,
  filename: null,
  uploadProgress: 0,
  jobProgress: 0,
  jobStatus: "queued",
  error: null,

  setUploadProgress: (progress: number) => set({ 
    uploadProgress: Math.min(100, Math.max(0, progress)) 
  }),

  setJobProgress: (progress: number) => set({ 
    jobProgress: Math.min(100, Math.max(0, progress)) 
  }),

  updateJobStatus: (nextStatus: ProjectStatus) => {
    const { jobStatus: currentStatus } = get();

    if (canTransition(currentStatus, nextStatus)) {
      set({ jobStatus: nextStatus });
      
      // Implicit progress adjustments based on status transitions
      if (nextStatus === "completed") {
        set({ jobProgress: 100, uploadProgress: 100, error: null });
      }
    } else {
      console.warn(
        `[State Machine Warning]: Blocked retrograde transition from '${currentStatus}' down to '${nextStatus}'`
      );
    }
  },

  resetStore: () => set({
    fileName: null,
    filename: null,
    uploadProgress: 0,
    jobProgress: 0,
    jobStatus: "queued",
    error: null,
  }),
}));
