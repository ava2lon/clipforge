"use client";

import { useCallback, useEffect, useState } from "react";
import { Loader2 } from "lucide-react";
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

type BrandProfile = {
  id: string;
  name: string;
  settings: Record<string, unknown>;
  created_at: string;
};

export function BrandProfilesPanel() {
  const [workspace, setWorkspace] = useState<WorkspaceSummary | null>(null);
  const [profiles, setProfiles] = useState<BrandProfile[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [migrationPending, setMigrationPending] = useState(false);
  const [name, setName] = useState("");
  const [primaryColor, setPrimaryColor] = useState("#080b12");
  const [accentColor, setAccentColor] = useState("#FDE047");
  const [busy, setBusy] = useState(false);

  const load = useCallback(async (wsId: string) => {
    setLoading(true);
    setError(null);
    try {
      const payload = await fetchWorkspaceJson<{ profiles: BrandProfile[] }>(
        `/api/studio/workspaces/${wsId}/brand-profiles`,
      );
      setProfiles(payload.profiles ?? []);
    } catch (cause) {
      const message = cause instanceof Error ? cause.message : "Could not load brand profiles.";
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

  async function createProfile() {
    if (!workspace || !name.trim()) return;
    setBusy(true);
    setError(null);
    try {
      await fetchWorkspaceJson(`/api/studio/workspaces/${workspace.workspace_id}/brand-profiles`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          name: name.trim(),
          settings: { source: "workspace_panel", primary_color: primaryColor, accent_color: accentColor },
        }),
      });
      setName("");
      await load(workspace.workspace_id);
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "Could not create brand profile.");
    } finally {
      setBusy(false);
    }
  }

  async function deleteProfile(profileId: string) {
    if (!workspace) return;
    setBusy(true);
    try {
      await fetchWorkspaceJson(`/api/studio/workspaces/${workspace.workspace_id}/brand-profiles/${profileId}`, {
        method: "DELETE",
      });
      await load(workspace.workspace_id);
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "Could not delete brand profile.");
    } finally {
      setBusy(false);
    }
  }

  const canManage = workspace ? can(workspace.role, "brand.manage") && !workspace.is_external : false;

  return (
    <Card className="border-neutral-900 bg-neutral-950/60">
      <CardHeader>
        <CardTitle className="text-sm font-bold uppercase tracking-wide text-neutral-100">
          Workspace Brand Profiles
        </CardTitle>
        <CardDescription className="text-xs text-neutral-500">
          Shared brand settings for the selected workspace. Your personal Brand Kit above stays unchanged.
        </CardDescription>
      </CardHeader>
      <CardContent className="space-y-4">
        {migrationPending ? (
          <p className="text-xs text-amber-300">
            Workspace collaboration is not activated yet. Apply supabase/migrations/workspace_phase10.sql to enable shared brand profiles.
          </p>
        ) : loading ? (
          <p className="flex items-center gap-2 text-xs text-neutral-400"><Loader2 className="h-4 w-4 animate-spin" /> Loading brand profiles…</p>
        ) : !workspace ? (
          <p className="text-xs text-neutral-400">No workspace memberships found yet.</p>
        ) : (
          <>
            {error ? <p className="text-xs text-red-400">{error}</p> : null}
            <div className="space-y-2">
              {profiles.length === 0 ? (
                <p className="text-xs text-neutral-500">No shared profiles in {workspace.name} yet.</p>
              ) : profiles.map((profile) => (
                <div key={profile.id} className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-neutral-900 bg-neutral-900/40 px-3 py-2">
                  <span className="text-xs font-semibold text-neutral-100">{profile.name}</span>
                  <span className="flex items-center gap-2">
                    {typeof profile.settings.primary_color === "string" ? (
                      <span className="h-3 w-3 rounded-sm border border-neutral-700" style={{ backgroundColor: profile.settings.primary_color }} />
                    ) : null}
                    {typeof profile.settings.accent_color === "string" ? (
                      <span className="h-3 w-3 rounded-sm border border-neutral-700" style={{ backgroundColor: profile.settings.accent_color }} />
                    ) : null}
                    {canManage ? (
                      <Button size="sm" variant="outline" disabled={busy} onClick={() => void deleteProfile(profile.id)}>Delete</Button>
                    ) : null}
                  </span>
                </div>
              ))}
            </div>
            {canManage ? (
              <div className="grid gap-3 border-t border-neutral-900 pt-4 sm:grid-cols-4">
                <div className="space-y-1">
                  <Label htmlFor="ws-brand-name">Profile name</Label>
                  <Input id="ws-brand-name" value={name} onChange={(e) => setName(e.target.value)} placeholder="Client launch kit" />
                </div>
                <div className="space-y-1">
                  <Label htmlFor="ws-brand-primary">Primary color</Label>
                  <Input id="ws-brand-primary" type="color" value={primaryColor} onChange={(e) => setPrimaryColor(e.target.value)} />
                </div>
                <div className="space-y-1">
                  <Label htmlFor="ws-brand-accent">Accent color</Label>
                  <Input id="ws-brand-accent" type="color" value={accentColor} onChange={(e) => setAccentColor(e.target.value)} />
                </div>
                <div className="flex items-end">
                  <Button size="sm" disabled={busy || !name.trim()} onClick={() => void createProfile()}>
                    {busy ? <Loader2 className="mr-2 h-4 w-4 animate-spin" /> : null} Create profile
                  </Button>
                </div>
              </div>
            ) : (
              <p className="text-[11px] text-neutral-600">Your role ({workspace.role}) cannot manage workspace brand profiles.</p>
            )}
          </>
        )}
      </CardContent>
    </Card>
  );
}
