"use client";

import Link from "next/link";
import { useEffect, useState } from "react";
import { Bell } from "lucide-react";
import {
  fetchMyWorkspaces,
  getSelectedWorkspaceId,
  resolveSelectedWorkspace,
  setSelectedWorkspaceId,
  type WorkspaceSummary,
} from "@/lib/workspaces/client";

export function WorkspaceSwitcher() {
  const [workspaces, setWorkspaces] = useState<WorkspaceSummary[]>([]);
  const [selectedId, setSelectedId] = useState<string>("");
  const [unread, setUnread] = useState(0);
  const [migrationPending, setMigrationPending] = useState(false);
  const [loaded, setLoaded] = useState(false);

  useEffect(() => {
    let active = true;
    (async () => {
      try {
        const result = await fetchMyWorkspaces();
        if (!active) return;
        setMigrationPending(Boolean(result.migrationPending));
        setWorkspaces(result.workspaces);
        const resolved = resolveSelectedWorkspace(result.workspaces, getSelectedWorkspaceId());
        if (resolved) setSelectedId(resolved.workspace_id);
      } catch {
        // The switcher is additive chrome; failures leave the default text.
      } finally {
        if (active) setLoaded(true);
      }
      try {
        const response = await fetch("/api/studio/collaboration/notifications", { cache: "no-store" });
        if (response.ok && active) {
          const payload = await response.json() as { unread_count?: number };
          setUnread(typeof payload.unread_count === "number" ? payload.unread_count : 0);
        }
      } catch {
        // Notifications are best-effort in the sidebar.
      }
    })();
    return () => {
      active = false;
    };
  }, []);

  if (!loaded) {
    return (
      <div className="rounded-xl border border-neutral-900 bg-neutral-950/40 p-4">
        <p className="text-xs font-semibold text-neutral-200">Workspace</p>
        <p className="mt-1 text-[11px] leading-relaxed text-neutral-500">Loading your workspaces…</p>
      </div>
    );
  }

  if (migrationPending) {
    return (
      <div className="rounded-xl border border-neutral-900 bg-neutral-950/40 p-4">
        <p className="text-xs font-semibold text-neutral-200">Workspace</p>
        <p className="mt-1 text-[11px] leading-relaxed text-neutral-500">
          Team workspaces are coded but not activated yet: an operator must apply
          the Phase 10 database migration. Personal projects work as before.
        </p>
      </div>
    );
  }

  if (workspaces.length === 0) {
    return (
      <div className="rounded-xl border border-neutral-900 bg-neutral-950/40 p-4">
        <p className="text-xs font-semibold text-neutral-200">Workspace</p>
        <p className="mt-1 text-[11px] leading-relaxed text-neutral-500">
          Manage projects, ingest source videos, review clips, maintain brand defaults, and inspect provider analytics.
        </p>
      </div>
    );
  }

  return (
    <div className="rounded-xl border border-neutral-900 bg-neutral-950/40 p-4">
      <label htmlFor="sidebar-workspace" className="text-xs font-semibold text-neutral-200">
        Workspace
      </label>
      <select
        id="sidebar-workspace"
        value={selectedId}
        onChange={(event) => {
          setSelectedWorkspaceId(event.target.value);
          window.location.reload();
        }}
        className="mt-2 w-full rounded-md border border-neutral-800 bg-neutral-900 px-2 py-1.5 text-xs text-neutral-100 focus:outline-none focus:ring-1 focus:ring-emerald-500"
      >
        {workspaces.map((w) => (
          <option key={w.workspace_id} value={w.workspace_id}>
            {w.name} ({w.role})
          </option>
        ))}
      </select>
      <Link
        href="/dashboard/workspace"
        className="mt-2 flex items-center gap-2 text-[11px] font-medium text-neutral-400 hover:text-emerald-300"
      >
        <Bell className="h-3.5 w-3.5" />
        Notifications
        {unread > 0 ? (
          <span className="rounded-full bg-emerald-500 px-1.5 py-0.5 text-[10px] font-bold text-neutral-950">
            {unread} unread
          </span>
        ) : (
          <span className="text-neutral-600">no unread</span>
        )}
      </Link>
    </div>
  );
}
