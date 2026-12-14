"use client";

import type { WorkspaceKind, WorkspaceRole } from "./roles";

export type WorkspaceSummary = {
  workspace_id: string;
  name: string;
  kind: WorkspaceKind;
  role: WorkspaceRole;
  is_external: boolean;
  client_id: string | null;
  owner_id: string;
  archived_at: string | null;
};

export type WorkspaceMembershipsResponse = {
  workspaces: WorkspaceSummary[];
  migrationPending?: boolean;
};

const SELECTED_KEY = "clipforge.selectedWorkspaceId";

export function getSelectedWorkspaceId(): string | null {
  try {
    return window.localStorage.getItem(SELECTED_KEY);
  } catch {
    return null;
  }
}

export function setSelectedWorkspaceId(workspaceId: string): void {
  try {
    window.localStorage.setItem(SELECTED_KEY, workspaceId);
  } catch {
    // Storage may be unavailable (private mode); selection just will not persist.
  }
}

/** Pick the stored selection when it still exists, else the personal/first workspace. */
export function resolveSelectedWorkspace(
  workspaces: WorkspaceSummary[],
  storedId: string | null,
): WorkspaceSummary | null {
  if (workspaces.length === 0) return null;
  const stored = storedId ? workspaces.find((w) => w.workspace_id === storedId) : undefined;
  if (stored) return stored;
  return workspaces.find((w) => w.kind === "personal") ?? workspaces[0];
}

export async function fetchMyWorkspaces(signal?: AbortSignal): Promise<WorkspaceMembershipsResponse> {
  const response = await fetch("/api/studio/workspaces", { cache: "no-store", signal });
  const payload = (await response.json().catch(() => ({}))) as WorkspaceMembershipsResponse & { error?: string };
  if (response.status === 503 && payload.migrationPending) {
    return { workspaces: [], migrationPending: true };
  }
  if (!response.ok) {
    throw new Error(payload.error || "Could not load your workspaces.");
  }
  return { workspaces: Array.isArray(payload.workspaces) ? payload.workspaces : [] };
}

export async function fetchWorkspaceJson<T>(path: string, init?: RequestInit): Promise<T> {
  const response = await fetch(path, { cache: "no-store", ...init });
  const payload = (await response.json().catch(() => ({}))) as T & { error?: string };
  if (!response.ok) {
    throw new Error(payload.error || "Workspace request failed.");
  }
  return payload;
}
