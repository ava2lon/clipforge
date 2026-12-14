"use client";

import { useCallback, useEffect, useState } from "react";
import { Loader2 } from "lucide-react";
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
  type WorkspaceSummary,
} from "@/lib/workspaces/client";
import { can } from "@/lib/workspaces/roles";

type ClientRecord = {
  id: string;
  name: string;
  contact_email: string | null;
  notes: string | null;
  archived_at: string | null;
  created_at: string;
};

export function ClientsPanel() {
  const [workspace, setWorkspace] = useState<WorkspaceSummary | null>(null);
  const [clients, setClients] = useState<ClientRecord[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [migrationPending, setMigrationPending] = useState(false);
  const [name, setName] = useState("");
  const [contactEmail, setContactEmail] = useState("");
  const [notes, setNotes] = useState("");
  const [busy, setBusy] = useState(false);

  const load = useCallback(async (wsId: string) => {
    setLoading(true);
    setError(null);
    try {
      const payload = await fetchWorkspaceJson<{ clients: ClientRecord[] }>(
        `/api/studio/workspaces/${wsId}/clients`,
      );
      setClients(payload.clients ?? []);
    } catch (cause) {
      const message = cause instanceof Error ? cause.message : "Could not load clients.";
      setError(message);
      if (message.includes("not installed")) setMigrationPending(true);
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    let active = true;
    (async () => {
      try {
        const result = await fetchMyWorkspaces();
        if (!active) return;
        if (result.migrationPending) {
          setMigrationPending(true);
          setLoading(false);
          return;
        }
        const resolved = resolveSelectedWorkspace(result.workspaces, getSelectedWorkspaceId());
        if (resolved) {
          setWorkspace(resolved);
          await load(resolved.workspace_id);
        } else {
          setLoading(false);
        }
      } catch (cause) {
        if (active) {
          setError(cause instanceof Error ? cause.message : "Could not load workspaces.");
          setLoading(false);
        }
      }
    })();
    return () => {
      active = false;
    };
  }, [load]);

  async function createClient() {
    if (!workspace || !name.trim()) return;
    setBusy(true);
    setError(null);
    try {
      await fetchWorkspaceJson(`/api/studio/workspaces/${workspace.workspace_id}/clients`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          name: name.trim(),
          contact_email: contactEmail.trim() || undefined,
          notes: notes.trim() || undefined,
        }),
      });
      setName("");
      setContactEmail("");
      setNotes("");
      await load(workspace.workspace_id);
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "Could not create client.");
    } finally {
      setBusy(false);
    }
  }

  async function archiveClient(clientId: string) {
    if (!workspace) return;
    setBusy(true);
    try {
      await fetchWorkspaceJson(`/api/studio/workspaces/${workspace.workspace_id}/clients/${clientId}`, {
        method: "DELETE",
      });
      await load(workspace.workspace_id);
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "Could not archive client.");
    } finally {
      setBusy(false);
    }
  }

  const canManage = workspace ? can(workspace.role, "clients.manage") && !workspace.is_external : false;

  return (
    <Card className="border-neutral-900 bg-neutral-950/60">
      <CardHeader>
        <CardTitle className="text-sm font-bold uppercase tracking-wide text-neutral-100">Clients</CardTitle>
        <CardDescription className="text-xs text-neutral-500">
          Client records scope agency work. External client accounts only ever see their own client&apos;s projects.
        </CardDescription>
      </CardHeader>
      <CardContent className="space-y-4">
        {migrationPending ? (
          <p className="text-xs text-amber-300">
            Workspace collaboration is not activated yet. Apply supabase/migrations/workspace_phase10.sql to enable clients.
          </p>
        ) : loading ? (
          <p className="flex items-center gap-2 text-xs text-neutral-400"><Loader2 className="h-4 w-4 animate-spin" /> Loading clients…</p>
        ) : !workspace ? (
          <p className="text-xs text-neutral-400">No workspace memberships found yet. Create one from the Workspace page.</p>
        ) : (
          <>
            {error ? <p className="text-xs text-red-400">{error}</p> : null}
            <div className="space-y-2">
              {clients.length === 0 ? (
                <p className="text-xs text-neutral-500">No clients in {workspace.name} yet.</p>
              ) : clients.map((client) => (
                <div key={client.id} className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-neutral-900 bg-neutral-900/40 px-3 py-2">
                  <div>
                    <span className="text-xs font-semibold text-neutral-100">{client.name}</span>
                    {client.contact_email ? <span className="ml-2 text-[11px] text-neutral-500">{client.contact_email}</span> : null}
                    {client.archived_at ? <Badge className="ml-2 bg-neutral-800 text-neutral-300">archived</Badge> : null}
                  </div>
                  {canManage && !client.archived_at ? (
                    <Button size="sm" variant="outline" disabled={busy} onClick={() => void archiveClient(client.id)}>
                      Archive
                    </Button>
                  ) : null}
                </div>
              ))}
            </div>
            {canManage ? (
              <div className="grid gap-3 border-t border-neutral-900 pt-4 sm:grid-cols-3">
                <div className="space-y-1">
                  <Label htmlFor="client-name">Name</Label>
                  <Input id="client-name" value={name} onChange={(e) => setName(e.target.value)} placeholder="Acme Corp" />
                </div>
                <div className="space-y-1">
                  <Label htmlFor="client-email">Contact email</Label>
                  <Input id="client-email" type="email" value={contactEmail} onChange={(e) => setContactEmail(e.target.value)} placeholder="ops@acme.example" />
                </div>
                <div className="space-y-1">
                  <Label htmlFor="client-notes">Notes</Label>
                  <Input id="client-notes" value={notes} onChange={(e) => setNotes(e.target.value)} placeholder="Internal notes" />
                </div>
                <div>
                  <Button size="sm" disabled={busy || !name.trim()} onClick={() => void createClient()}>
                    {busy ? <Loader2 className="mr-2 h-4 w-4 animate-spin" /> : null} Add client
                  </Button>
                </div>
              </div>
            ) : (
              <p className="text-[11px] text-neutral-600">Your role ({workspace.role}) cannot manage clients.</p>
            )}
          </>
        )}
      </CardContent>
    </Card>
  );
}
