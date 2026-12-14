"use client";

import Link from "next/link";
import { useState } from "react";
import { useSearchParams } from "next/navigation";
import { Loader2 } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";

export function InviteAccept() {
  const params = useSearchParams();
  const token = params.get("token") ?? "";
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [done, setDone] = useState<string | null>(null);

  async function act(path: string, successMessage: string) {
    setBusy(true);
    setError(null);
    try {
      const response = await fetch(path, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ token }),
      });
      const payload = await response.json().catch(() => ({})) as { error?: string };
      if (response.status === 401) {
        throw new Error("Sign in with the invited email first, then open this link again.");
      }
      if (!response.ok) throw new Error(payload.error || "Could not process this invitation.");
      setDone(successMessage);
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "Could not process this invitation.");
    } finally {
      setBusy(false);
    }
  }

  return (
    <Card className="mx-auto max-w-lg border-neutral-900 bg-neutral-950/60">
      <CardHeader>
        <CardTitle className="text-sm font-bold uppercase tracking-wide text-neutral-100">Workspace invitation</CardTitle>
        <CardDescription className="text-xs text-neutral-500">
          Accepting joins the workspace with the role you were invited with. Your signed-in email must match the invitation.
        </CardDescription>
      </CardHeader>
      <CardContent className="space-y-4">
        {!token ? (
          <p className="text-xs text-red-400">This link has no invitation token. Ask the workspace admin for a fresh link.</p>
        ) : done ? (
          <>
            <p className="text-xs text-emerald-300">{done}</p>
            <Link href="/dashboard/workspace" className="text-xs font-semibold text-emerald-300 underline">
              Open your workspace
            </Link>
          </>
        ) : (
          <>
            {error ? <p className="text-xs text-red-400">{error}</p> : null}
            <div className="flex flex-wrap gap-2">
              <Button size="sm" disabled={busy} onClick={() => void act("/api/studio/workspaces/accept", "You have joined the workspace.")}>
                {busy ? <Loader2 className="mr-2 h-4 w-4 animate-spin" /> : null} Accept invitation
              </Button>
              <Button size="sm" variant="outline" disabled={busy} onClick={() => void act("/api/studio/workspaces/decline", "Invitation declined.")}>
                Decline
              </Button>
            </div>
            <p className="text-[11px] text-neutral-600">
              Expired or revoked links cannot be reused — ask an admin to resend if this fails.
            </p>
          </>
        )}
      </CardContent>
    </Card>
  );
}
