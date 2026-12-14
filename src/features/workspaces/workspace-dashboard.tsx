"use client";

import { useCallback, useEffect, useMemo, useState } from "react";
import { createBrowserClient } from "@supabase/ssr";
import { Check, Copy, Loader2, RefreshCw, Send, Trash2 } from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import {
  fetchMyWorkspaces,
  fetchWorkspaceJson,
  getSelectedWorkspaceId,
  resolveSelectedWorkspace,
  setSelectedWorkspaceId,
  type WorkspaceSummary,
} from "@/lib/workspaces/client";
import {
  INVITABLE_ROLES,
  can,
  canGrantRole,
  canManageMember,
  type WorkspaceKind,
  type WorkspaceRole,
} from "@/lib/workspaces/roles";
import { ClientsPanel } from "./clients-panel";

type Member = {
  id: string;
  user_id: string;
  email: string | null;
  role: WorkspaceRole;
  is_external: boolean;
  client_id: string | null;
};

type Invite = {
  id: string;
  email: string;
  role: WorkspaceRole;
  status: string;
  expires_at: string;
  resend_count: number;
};

type SharedProject = {
  id: string;
  title: string;
  status: string;
  client_id: string | null;
  access_restricted: boolean;
  effective_role: WorkspaceRole;
  is_owner: boolean;
};

type Usage = {
  project_count: number;
  job_count: number;
  billed_minutes: number;
  reserved_minutes: number;
  by_user: { user_id: string; jobs: number; billed_minutes: number; reserved_minutes: number }[];
};

type Activity = { id: string; event_type: string; summary: string; actor_id: string | null; created_at: string };
type AppNotification = { id: string; event_type: string; title: string; body: string; is_read: boolean; created_at: string };
type ClientRecord = { id: string; name: string; archived_at: string | null };

const selectClass =
  "w-full rounded-md border border-neutral-800 bg-neutral-900 px-2 py-1.5 text-xs text-neutral-100 focus:outline-none focus:ring-1 focus:ring-emerald-500";

export function WorkspaceDashboard() {
  const [workspaces, setWorkspaces] = useState<WorkspaceSummary[]>([]);
  const [selected, setSelected] = useState<WorkspaceSummary | null>(null);
  const [members, setMembers] = useState<Member[]>([]);
  const [invites, setInvites] = useState<Invite[]>([]);
  const [clients, setClients] = useState<ClientRecord[]>([]);
  const [sharedProjects, setSharedProjects] = useState<SharedProject[]>([]);
  const [ownProjects, setOwnProjects] = useState<{ id: string; title: string }[]>([]);
  const [usage, setUsage] = useState<Usage | null>(null);
  const [activity, setActivity] = useState<Activity[]>([]);
  const [notifications, setNotifications] = useState<AppNotification[]>([]);
  const [prefsEnabled, setPrefsEnabled] = useState(true);
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [migrationPending, setMigrationPending] = useState(false);

  const [newWsName, setNewWsName] = useState("");
  const [newWsKind, setNewWsKind] = useState<WorkspaceKind>("team");
  const [inviteEmail, setInviteEmail] = useState("");
  const [inviteRole, setInviteRole] = useState<WorkspaceRole>("editor");
  const [inviteExternal, setInviteExternal] = useState(false);
  const [inviteClientId, setInviteClientId] = useState("");
  const [inviteLink, setInviteLink] = useState<string | null>(null);
  const [copied, setCopied] = useState(false);
  const [assignProjectId, setAssignProjectId] = useState("");
  const [assignClientId, setAssignClientId] = useState("");
  const [assignRestricted, setAssignRestricted] = useState(false);

  const supabase = useMemo(
    () => createBrowserClient(process.env.NEXT_PUBLIC_SUPABASE_URL!, process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY!),
    [],
  );

  const loadWorkspaceData = useCallback(async (ws: WorkspaceSummary) => {
    const wsId = ws.workspace_id;
    const base = `/api/studio/workspaces/${wsId}`;
    const settle = async <T,>(promise: Promise<T>): Promise<T | null> => promise.catch(() => null);
    const [membersRes, invitesRes, projectsRes, activityRes, usageRes, clientsRes] = await Promise.all([
      settle(fetchWorkspaceJson<{ members: Member[] }>(`${base}/members`)),
      settle(fetchWorkspaceJson<{ invites: Invite[] }>(`${base}/invites`)),
      settle(fetchWorkspaceJson<{ projects: SharedProject[] }>(`${base}/projects`)),
      settle(fetchWorkspaceJson<{ activity: Activity[] }>(`${base}/activity`)),
      settle(fetchWorkspaceJson<Usage>(`${base}/usage`)),
      settle(fetchWorkspaceJson<{ clients: ClientRecord[] }>(`${base}/clients`)),
    ]);
    setMembers(membersRes?.members ?? []);
    setInvites(invitesRes?.invites ?? []);
    setSharedProjects(projectsRes?.projects ?? []);
    setActivity(activityRes?.activity ?? []);
    setUsage(usageRes ?? null);
    setClients((clientsRes?.clients ?? []).filter((c) => !c.archived_at));
  }, []);

  const loadNotifications = useCallback(async () => {
    try {
      const payload = await fetchWorkspaceJson<{ notifications: AppNotification[] }>("/api/studio/collaboration/notifications");
      setNotifications(payload.notifications ?? []);
    } catch {
      setNotifications([]);
    }
    try {
      const payload = await fetchWorkspaceJson<{ preferences: { enabled: boolean } }>("/api/studio/collaboration/notifications/preferences");
      setPrefsEnabled(payload.preferences?.enabled !== false);
    } catch {
      // Preferences default to enabled; failure keeps the toggle truthful enough.
    }
  }, []);

  const loadOwnProjects = useCallback(async () => {
    const { data } = await supabase.from("projects").select("id, title").order("created_at", { ascending: false }).limit(100);
    setOwnProjects((data ?? []) as { id: string; title: string }[]);
  }, [supabase]);

  useEffect(() => {
    let active = true;
    (async () => {
      setLoading(true);
      setError(null);
      try {
        const result = await fetchMyWorkspaces();
        if (!active) return;
        if (result.migrationPending) {
          setMigrationPending(true);
          setLoading(false);
          return;
        }
        setWorkspaces(result.workspaces);
        const resolved = resolveSelectedWorkspace(result.workspaces, getSelectedWorkspaceId());
        setSelected(resolved);
        if (resolved) {
          setSelectedWorkspaceId(resolved.workspace_id);
          await loadWorkspaceData(resolved);
        }
        await Promise.all([loadNotifications(), loadOwnProjects()]);
      } catch (cause) {
        if (active) setError(cause instanceof Error ? cause.message : "Could not load workspaces.");
      } finally {
        if (active) setLoading(false);
      }
    })();
    return () => {
      active = false;
    };
  }, [loadNotifications, loadOwnProjects, loadWorkspaceData]);

  async function switchWorkspace(wsId: string) {
    const ws = workspaces.find((w) => w.workspace_id === wsId) ?? null;
    setSelected(ws);
    setSelectedWorkspaceId(wsId);
    setInviteLink(null);
    if (ws) await loadWorkspaceData(ws);
  }

  async function createWorkspace() {
    if (!newWsName.trim()) return;
    setBusy(true);
    setError(null);
    try {
      const payload = await fetchWorkspaceJson<{ workspace: WorkspaceSummary } & { workspace_id?: string }>("/api/studio/workspaces", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ name: newWsName.trim(), kind: newWsKind }),
      });
      setNewWsName("");
      const result = await fetchMyWorkspaces();
      setWorkspaces(result.workspaces);
      const created = result.workspaces.find((w) => w.name === payload.workspace?.name) ?? result.workspaces[0] ?? null;
      if (created) {
        setSelected(created);
        setSelectedWorkspaceId(created.workspace_id);
        await loadWorkspaceData(created);
      }
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "Could not create workspace.");
    } finally {
      setBusy(false);
    }
  }

  async function changeRole(member: Member, role: WorkspaceRole) {
    if (!selected) return;
    setBusy(true);
    setError(null);
    try {
      await fetchWorkspaceJson(`/api/studio/workspaces/${selected.workspace_id}/members/${member.user_id}`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ role }),
      });
      await loadWorkspaceData(selected);
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "Could not update role.");
    } finally {
      setBusy(false);
    }
  }

  async function removeMember(member: Member) {
    if (!selected) return;
    setBusy(true);
    setError(null);
    try {
      await fetchWorkspaceJson(`/api/studio/workspaces/${selected.workspace_id}/members/${member.user_id}`, { method: "DELETE" });
      await loadWorkspaceData(selected);
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "Could not remove member.");
    } finally {
      setBusy(false);
    }
  }

  async function createInvite() {
    if (!selected || !inviteEmail.trim()) return;
    setBusy(true);
    setError(null);
    setInviteLink(null);
    setCopied(false);
    try {
      const payload = await fetchWorkspaceJson<{ inviteUrl: string }>("/api/studio/workspaces/" + selected.workspace_id + "/invites", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          email: inviteEmail.trim(),
          role: inviteRole,
          is_external: inviteExternal,
          client_id: inviteExternal && inviteClientId ? inviteClientId : undefined,
        }),
      });
      setInviteLink(`${window.location.origin}${payload.inviteUrl.startsWith("/") ? payload.inviteUrl : `/${payload.inviteUrl}`}`);
      setInviteEmail("");
      await loadWorkspaceData(selected);
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "Could not create invitation.");
    } finally {
      setBusy(false);
    }
  }

  async function resendInvite(inviteId: string) {
    if (!selected) return;
    setBusy(true);
    setError(null);
    setCopied(false);
    try {
      const payload = await fetchWorkspaceJson<{ inviteUrl: string }>(
        `/api/studio/workspaces/${selected.workspace_id}/invites/${inviteId}`,
        { method: "POST" },
      );
      setInviteLink(`${window.location.origin}${payload.inviteUrl}`);
      await loadWorkspaceData(selected);
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "Could not resend invitation.");
    } finally {
      setBusy(false);
    }
  }

  async function revokeInvite(inviteId: string) {
    if (!selected) return;
    setBusy(true);
    try {
      await fetchWorkspaceJson(`/api/studio/workspaces/${selected.workspace_id}/invites/${inviteId}`, { method: "DELETE" });
      await loadWorkspaceData(selected);
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "Could not revoke invitation.");
    } finally {
      setBusy(false);
    }
  }

  async function assignProject() {
    if (!selected || !assignProjectId) return;
    setBusy(true);
    setError(null);
    try {
      await fetchWorkspaceJson(`/api/studio/workspaces/${selected.workspace_id}/projects/${assignProjectId}`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          assign: true,
          client_id: assignClientId || null,
          access_restricted: assignRestricted,
        }),
      });
      await loadWorkspaceData(selected);
      await loadOwnProjects();
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "Could not assign project.");
    } finally {
      setBusy(false);
    }
  }

  async function archiveWorkspace() {
    if (!selected) return;
    setBusy(true);
    try {
      await fetchWorkspaceJson(`/api/studio/workspaces/${selected.workspace_id}`, { method: "DELETE" });
      const result = await fetchMyWorkspaces();
      setWorkspaces(result.workspaces);
      const resolved = resolveSelectedWorkspace(result.workspaces, null);
      setSelected(resolved);
      if (resolved) await loadWorkspaceData(resolved);
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "Could not archive workspace.");
    } finally {
      setBusy(false);
    }
  }

  async function markAllRead() {
    try {
      await fetchWorkspaceJson("/api/studio/collaboration/notifications", {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ all: true }),
      });
      await loadNotifications();
    } catch {
      // Leave notification states untouched on failure.
    }
  }

  async function togglePrefs(enabled: boolean) {
    setPrefsEnabled(enabled);
    try {
      await fetchWorkspaceJson("/api/studio/collaboration/notifications/preferences", {
        method: "PUT",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ enabled }),
      });
    } catch (cause) {
      setPrefsEnabled(!enabled);
      setError(cause instanceof Error ? cause.message : "Could not save notification preferences.");
    }
  }

  const wsId = selected?.workspace_id ?? "";
  const canManageMembers = selected ? can(selected.role, "members.manage") : false;
  const canInvite = selected ? can(selected.role, "invites.manage") : false;
  const canAssign = selected ? can(selected.role, "projects.assign") : false;

  if (migrationPending) {
    return (
      <Card className="border-amber-900/60 bg-neutral-950/60">
        <CardHeader>
          <CardTitle className="text-sm font-bold uppercase tracking-wide text-amber-200">Workspaces not activated yet</CardTitle>
          <CardDescription className="text-xs text-neutral-400">
            The collaboration UI is built, but its database tables are not installed in this environment yet.
            An operator must apply <code className="text-neutral-200">supabase/migrations/workspace_phase10.sql</code> in
            Supabase, after which this page works automatically. Your personal projects and workflows are unaffected.
          </CardDescription>
        </CardHeader>
      </Card>
    );
  }

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-end justify-between gap-3 px-1">
        <div>
          <h1 className="text-xl font-black uppercase font-mono tracking-tight text-neutral-100">Workspace</h1>
          <p className="text-xs font-medium text-neutral-400">
            Team and agency collaboration: members, invitations, shared projects, clients, usage, and activity.
          </p>
        </div>
        {workspaces.length > 0 ? (
          <div className="w-64">
            <Label htmlFor="ws-switch">Current workspace</Label>
            <select id="ws-switch" className={selectClass} value={wsId} onChange={(e) => void switchWorkspace(e.target.value)}>
              {workspaces.map((w) => (
                <option key={w.workspace_id} value={w.workspace_id}>
                  {w.name} — {w.kind} ({w.role})
                </option>
              ))}
            </select>
          </div>
        ) : null}
      </div>

      {error ? <p className="rounded-lg border border-red-900/60 bg-red-950/30 px-3 py-2 text-xs text-red-300">{error}</p> : null}
      {loading ? (
        <p className="flex items-center gap-2 text-xs text-neutral-400"><Loader2 className="h-4 w-4 animate-spin" /> Loading workspace…</p>
      ) : null}

      <Card className="border-neutral-900 bg-neutral-950/60">
        <CardHeader>
          <CardTitle className="text-sm font-bold uppercase tracking-wide text-neutral-100">Create workspace</CardTitle>
          <CardDescription className="text-xs text-neutral-500">Personal, team, agency, or a dedicated client workspace. You become its owner.</CardDescription>
        </CardHeader>
        <CardContent className="flex flex-wrap items-end gap-3">
          <div className="min-w-48 flex-1 space-y-1">
            <Label htmlFor="new-ws-name">Name</Label>
            <Input id="new-ws-name" value={newWsName} onChange={(e) => setNewWsName(e.target.value)} placeholder="Studio team" />
          </div>
          <div className="w-40 space-y-1">
            <Label htmlFor="new-ws-kind">Kind</Label>
            <select id="new-ws-kind" className={selectClass} value={newWsKind} onChange={(e) => setNewWsKind(e.target.value as WorkspaceKind)}>
              <option value="team">Team</option>
              <option value="agency">Agency</option>
              <option value="client">Client</option>
              <option value="personal">Personal</option>
            </select>
          </div>
          <Button size="sm" disabled={busy || !newWsName.trim()} onClick={() => void createWorkspace()}>Create</Button>
        </CardContent>
      </Card>

      {selected ? (
        <>
          <div className="grid gap-6 xl:grid-cols-2">
            <Card className="border-neutral-900 bg-neutral-950/60">
              <CardHeader>
                <CardTitle className="flex items-center justify-between text-sm font-bold uppercase tracking-wide text-neutral-100">
                  Members
                  <Badge className="bg-neutral-800 text-neutral-200">{selected.name} · {selected.role}</Badge>
                </CardTitle>
                <CardDescription className="text-xs text-neutral-500">Roles are enforced by the backend on every operation.</CardDescription>
              </CardHeader>
              <CardContent className="space-y-2">
                {members.length === 0 ? (
                  <p className="text-xs text-neutral-500">No members loaded. {selected.is_external ? "Client accounts cannot view the directory." : ""}</p>
                ) : members.map((member) => (
                  <div key={member.id} className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-neutral-900 bg-neutral-900/40 px-3 py-2">
                    <div className="text-xs">
                      <span className="font-semibold text-neutral-100">{member.email ?? member.user_id.slice(0, 8)}</span>
                      {member.is_external ? <Badge className="ml-2 bg-sky-900 text-sky-200">client</Badge> : null}
                      <span className="ml-2 text-neutral-500">{member.role}</span>
                    </div>
                    {canManageMembers && canManageMember(selected.role, member.role) ? (
                      <span className="flex items-center gap-2">
                        <select
                          aria-label={`Role for ${member.email ?? member.user_id}`}
                          className="rounded-md border border-neutral-800 bg-neutral-900 px-2 py-1 text-[11px] text-neutral-100"
                          value={member.role}
                          disabled={busy || !canGrantRole(selected.role, member.role)}
                          onChange={(e) => void changeRole(member, e.target.value as WorkspaceRole)}
                        >
                          {(["viewer", "reviewer", "editor", "admin", "owner"] as WorkspaceRole[]).map((r) => (
                            <option key={r} value={r} disabled={r === "owner" && member.role !== "owner"}>{r}</option>
                          ))}
                        </select>
                        <Button size="sm" variant="outline" disabled={busy} onClick={() => void removeMember(member)} aria-label="Remove member">
                          <Trash2 className="h-3.5 w-3.5" />
                        </Button>
                      </span>
                    ) : null}
                  </div>
                ))}
                {selected.role === "owner" ? (
                  <div className="border-t border-neutral-900 pt-3">
                    <Button size="sm" variant="outline" disabled={busy} onClick={() => void archiveWorkspace()}>
                      Archive this workspace
                    </Button>
                    <p className="mt-1 text-[11px] text-neutral-600">Archiving hides it from switching; project data is kept.</p>
                  </div>
                ) : null}
              </CardContent>
            </Card>

            <Card className="border-neutral-900 bg-neutral-950/60">
              <CardHeader>
                <CardTitle className="text-sm font-bold uppercase tracking-wide text-neutral-100">Invitations</CardTitle>
                <CardDescription className="text-xs text-neutral-500">
                  Links expire in 7 days, work once, and only for the invited email. No email is sent automatically — copy the link to share it.
                </CardDescription>
              </CardHeader>
              <CardContent className="space-y-3">
                {canInvite ? (
                  <div className="grid gap-3 sm:grid-cols-2">
                    <div className="space-y-1">
                      <Label htmlFor="invite-email">Email</Label>
                      <Input id="invite-email" type="email" value={inviteEmail} onChange={(e) => setInviteEmail(e.target.value)} placeholder="teammate@example.com" />
                    </div>
                    <div className="space-y-1">
                      <Label htmlFor="invite-role">Role</Label>
                      <select id="invite-role" className={selectClass} value={inviteRole} onChange={(e) => setInviteRole(e.target.value as WorkspaceRole)}>
                        {INVITABLE_ROLES.map((r) => <option key={r} value={r}>{r}</option>)}
                      </select>
                    </div>
                    <label className="flex items-center gap-2 text-xs text-neutral-300">
                      <input type="checkbox" checked={inviteExternal} onChange={(e) => setInviteExternal(e.target.checked)} />
                      External client account
                    </label>
                    {inviteExternal ? (
                      <div className="space-y-1">
                        <Label htmlFor="invite-client">Client</Label>
                        <select id="invite-client" className={selectClass} value={inviteClientId} onChange={(e) => setInviteClientId(e.target.value)}>
                          <option value="">Select client…</option>
                          {clients.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}
                        </select>
                      </div>
                    ) : null}
                    <div>
                      <Button size="sm" disabled={busy || !inviteEmail.trim() || (inviteExternal && !inviteClientId)} onClick={() => void createInvite()}>
                        <Send className="mr-2 h-3.5 w-3.5" /> Create invitation link
                      </Button>
                    </div>
                  </div>
                ) : (
                  <p className="text-[11px] text-neutral-600">Your role ({selected.role}) cannot invite members.</p>
                )}
                {inviteLink ? (
                  <div className="flex flex-wrap items-center gap-2 rounded-lg border border-emerald-900/60 bg-emerald-950/20 px-3 py-2">
                    <Input readOnly value={inviteLink} className="min-w-64 flex-1" aria-label="Invitation link" />
                    <Button size="sm" variant="outline" onClick={() => {
                      void navigator.clipboard?.writeText(inviteLink).then(() => setCopied(true)).catch(() => setCopied(false));
                    }}>
                      {copied ? <Check className="mr-1 h-3.5 w-3.5" /> : <Copy className="mr-1 h-3.5 w-3.5" />}
                      {copied ? "Copied" : "Copy"}
                    </Button>
                  </div>
                ) : null}
                <div className="space-y-2">
                  {invites.length === 0 ? (
                    <p className="text-xs text-neutral-600">No invitations {canInvite ? "created yet" : "visible to your role"}.</p>
                  ) : invites.map((invite) => (
                    <div key={invite.id} className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-neutral-900 bg-neutral-900/40 px-3 py-2 text-xs">
                      <span>
                        <span className="font-semibold text-neutral-100">{invite.email}</span>
                        <span className="ml-2 text-neutral-500">{invite.role} · {invite.status}</span>
                      </span>
                      {canInvite && invite.status === "pending" ? (
                        <span className="flex gap-2">
                          <Button size="sm" variant="outline" disabled={busy} onClick={() => void resendInvite(invite.id)}>
                            <RefreshCw className="mr-1 h-3 w-3" /> Resend
                          </Button>
                          <Button size="sm" variant="outline" disabled={busy} onClick={() => void revokeInvite(invite.id)}>Revoke</Button>
                        </span>
                      ) : null}
                    </div>
                  ))}
                </div>
              </CardContent>
            </Card>
          </div>

          <Card className="border-neutral-900 bg-neutral-950/60">
            <CardHeader>
              <CardTitle className="text-sm font-bold uppercase tracking-wide text-neutral-100">Shared projects</CardTitle>
              <CardDescription className="text-xs text-neutral-500">
                Assign an existing project to this workspace. Projects keep their IDs, jobs, and storage — access widens only for authorized members.
              </CardDescription>
            </CardHeader>
            <CardContent className="space-y-3">
              {sharedProjects.length === 0 ? (
                <p className="text-xs text-neutral-500">No projects in this workspace are visible to you yet.</p>
              ) : sharedProjects.map((project) => (
                <div key={project.id} className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-neutral-900 bg-neutral-900/40 px-3 py-2 text-xs">
                  <span className="font-semibold text-neutral-100">{project.title}</span>
                  <span className="flex items-center gap-2 text-neutral-500">
                    <span>{project.status}</span>
                    <Badge className="bg-neutral-800 text-neutral-200">{project.effective_role}</Badge>
                    {project.access_restricted ? <Badge className="bg-amber-900 text-amber-200">restricted</Badge> : null}
                    {project.is_owner ? <Badge className="bg-emerald-900 text-emerald-200">yours</Badge> : null}
                  </span>
                </div>
              ))}
              {canAssign ? (
                <div className="grid gap-3 border-t border-neutral-900 pt-4 sm:grid-cols-4">
                  <div className="space-y-1">
                    <Label htmlFor="assign-project">Project</Label>
                    <select id="assign-project" className={selectClass} value={assignProjectId} onChange={(e) => setAssignProjectId(e.target.value)}>
                      <option value="">Select a project…</option>
                      {ownProjects.map((p) => <option key={p.id} value={p.id}>{p.title}</option>)}
                    </select>
                  </div>
                  <div className="space-y-1">
                    <Label htmlFor="assign-client">Client (optional)</Label>
                    <select id="assign-client" className={selectClass} value={assignClientId} onChange={(e) => setAssignClientId(e.target.value)}>
                      <option value="">None</option>
                      {clients.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}
                    </select>
                  </div>
                  <label className="flex items-center gap-2 pt-6 text-xs text-neutral-300">
                    <input type="checkbox" checked={assignRestricted} onChange={(e) => setAssignRestricted(e.target.checked)} />
                    Restrict to collaborators
                  </label>
                  <div className="flex items-end">
                    <Button size="sm" disabled={busy || !assignProjectId} onClick={() => void assignProject()}>Assign to workspace</Button>
                  </div>
                </div>
              ) : (
                <p className="text-[11px] text-neutral-600">Your role ({selected.role}) cannot assign projects.</p>
              )}
            </CardContent>
          </Card>

          <ClientsPanel key={wsId} />

          <div className="grid gap-6 xl:grid-cols-2">
            <Card className="border-neutral-900 bg-neutral-950/60">
              <CardHeader>
                <CardTitle className="text-sm font-bold uppercase tracking-wide text-neutral-100">Usage attribution</CardTitle>
                <CardDescription className="text-xs text-neutral-500">
                  Who consumed processing quota on this workspace&apos;s projects. Billing remains per-user as before.
                </CardDescription>
              </CardHeader>
              <CardContent className="space-y-2 text-xs">
                {usage ? (
                  <>
                    <p className="text-neutral-300">
                      {usage.project_count} projects · {usage.job_count} jobs · {usage.billed_minutes} billed minutes · {usage.reserved_minutes} minutes reserved
                    </p>
                    {usage.by_user.map((row) => (
                      <div key={row.user_id} className="flex justify-between rounded-lg border border-neutral-900 bg-neutral-900/40 px-3 py-2">
                        <span className="text-neutral-300">{row.user_id === "unattributed" ? "Unattributed (legacy jobs)" : row.user_id.slice(0, 8)}</span>
                        <span className="text-neutral-500">{row.jobs} jobs · {row.billed_minutes} min billed{row.reserved_minutes ? ` · ${row.reserved_minutes} reserved` : ""}</span>
                      </div>
                    ))}
                  </>
                ) : (
                  <p className="text-neutral-600">Usage detail is visible to workspace owners and admins.</p>
                )}
              </CardContent>
            </Card>

            <Card className="border-neutral-900 bg-neutral-950/60">
              <CardHeader>
                <CardTitle className="flex items-center justify-between text-sm font-bold uppercase tracking-wide text-neutral-100">
                  Notifications
                  <Button size="sm" variant="outline" onClick={() => void markAllRead()}>Mark all read</Button>
                </CardTitle>
                <CardDescription className="text-xs text-neutral-500">Workspace events addressed to you. Private content stays behind your permissions.</CardDescription>
              </CardHeader>
              <CardContent className="space-y-2">
                <label className="flex items-center gap-2 text-xs text-neutral-300">
                  <input type="checkbox" checked={prefsEnabled} onChange={(e) => void togglePrefs(e.target.checked)} />
                  In-app notifications enabled
                </label>
                {notifications.length === 0 ? (
                  <p className="text-xs text-neutral-600">No notifications yet.</p>
                ) : notifications.map((n) => (
                  <div key={n.id} className="rounded-lg border border-neutral-900 bg-neutral-900/40 px-3 py-2 text-xs">
                    <span className={n.is_read ? "text-neutral-400" : "font-semibold text-neutral-100"}>{n.title}</span>
                    {n.body ? <p className="mt-0.5 text-neutral-500">{n.body}</p> : null}
                    <p className="mt-0.5 text-[10px] text-neutral-600">{new Date(n.created_at).toLocaleString()} · {n.event_type}</p>
                  </div>
                ))}
              </CardContent>
            </Card>
          </div>

          <Card className="border-neutral-900 bg-neutral-950/60">
            <CardHeader>
              <CardTitle className="text-sm font-bold uppercase tracking-wide text-neutral-100">Activity</CardTitle>
              <CardDescription className="text-xs text-neutral-500">Latest workspace events you are permitted to see.</CardDescription>
            </CardHeader>
            <CardContent className="space-y-2">
              {activity.length === 0 ? (
                <p className="text-xs text-neutral-600">No activity recorded yet.</p>
              ) : activity.map((row) => (
                <div key={row.id} className="flex flex-wrap justify-between gap-2 rounded-lg border border-neutral-900 bg-neutral-900/40 px-3 py-2 text-xs">
                  <span className="text-neutral-300">{row.summary}</span>
                  <span className="text-neutral-600">{row.event_type} · {new Date(row.created_at).toLocaleString()}</span>
                </div>
              ))}
            </CardContent>
          </Card>
        </>
      ) : !loading ? (
        <Card className="border-neutral-900 bg-neutral-950/60">
          <CardContent className="pt-6 text-xs text-neutral-400">
            You do not belong to any workspace yet. Create your first one above — it becomes your personal workspace.
          </CardContent>
        </Card>
      ) : null}
    </div>
  );
}
