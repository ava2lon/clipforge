"use client";

import { useCallback, useEffect, useState } from "react";
import Link from "next/link";
import { AlertCircle, ArrowLeft, Loader2 } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { formatMinorUnits } from "@/lib/billing/policy";
import { fetchMyWorkspaces, getSelectedWorkspaceId, type WorkspaceSummary } from "@/lib/workspaces/client";

const selectClass = "w-full rounded-md border border-neutral-800 bg-neutral-900 px-2 py-1.5 text-xs text-neutral-100 focus:outline-none focus:ring-1 focus:ring-emerald-500";
async function fetchJson(url: string, init?: RequestInit): Promise<any> {
  const res = await fetch(url, { ...init, headers: { "Content-Type": "application/json", ...(init?.headers ?? {}) }, cache: "no-store" });
  const payload: any = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(payload?.error?.message ?? payload?.error ?? `Request failed (${res.status}).`);
  return payload;
}
function priceLabel(r: any): string {
  if (!r) return "—";
  if (r.pricing_model === "free") return "Free";
  if (r.pricing_model === "subscription_included") return "Included with eligible plans";
  if (typeof r.price_minor !== "number") return "Price not configured";
  try { return formatMinorUnits(r.price_minor, typeof r.currency === "string" ? r.currency : "NGN"); } catch { return `${r.price_minor} ${r.currency ?? ""}`; }
}

export function ResourceDetail({ resourceId }: { resourceId: string }) {
  const [data, setData] = useState<any>(null); const [loading, setLoading] = useState(true); const [error, setError] = useState<string | null>(null); const [notice, setNotice] = useState<string | null>(null); const [busy, setBusy] = useState<string | null>(null);
  const [workspaces, setWorkspaces] = useState<WorkspaceSummary[]>([]); const [workspaceId, setWorkspaceId] = useState("");
  const [rating, setRating] = useState("5"); const [reviewBody, setReviewBody] = useState(""); const [responses, setResponses] = useState<Record<string, string>>({});

  const load = useCallback(async (ws: string) => {
    setLoading(true);
    try { const qs = ws ? `?workspace_id=${encodeURIComponent(ws)}` : ""; const d = await fetchJson(`/api/studio/marketplace/resources/${encodeURIComponent(resourceId)}${qs}`); setData(d); setError(null); }
    catch (err) { setError(err instanceof Error ? err.message : "Could not load this resource."); }
    finally { setLoading(false); }
  }, [resourceId]);

  useEffect(() => { void load(workspaceId); }, [load, workspaceId]);
  useEffect(() => { fetchMyWorkspaces().then((r) => { setWorkspaces(r.workspaces ?? []); const sel = getSelectedWorkspaceId(); if (sel && (r.workspaces ?? []).some((w) => w.workspace_id === sel)) setWorkspaceId(sel); }).catch(() => setWorkspaces([])); }, []);
  useEffect(() => {
    const params = new URLSearchParams(window.location.search); const reference = params.get("reference") ?? params.get("tx_ref");
    if (!reference || !reference.startsWith("mp_")) return;
    (async () => { try { const r = await fetchJson("/api/studio/marketplace/purchases/verify", { method: "POST", body: JSON.stringify({ reference }) }); setNotice(r.purchase?.status === "completed" ? "Purchase verified." : `Provider reports "${r.purchase?.status ?? "unknown"}"; no access granted.`); } catch (err) { setNotice(err instanceof Error ? `Verification did not complete: ${err.message}` : "Verification did not complete."); } finally { params.delete("reference"); params.delete("tx_ref"); window.history.replaceState({}, "", `${window.location.pathname}?${params.toString()}`); void load(workspaceId); } })();
  }, [load, workspaceId]);

  async function act(label: string, fn: () => Promise<void>) { setBusy(label); setError(null); setNotice(null); try { await fn(); } catch (err) { setError(err instanceof Error ? err.message : "Action failed."); } finally { setBusy(null); } }
  const resource = data?.resource; const access = data?.access;

  return (
    <div className="space-y-6">
      <Link href="/dashboard/marketplace" className="flex items-center gap-1 text-xs text-neutral-400 hover:text-neutral-200"><ArrowLeft className="h-3 w-3" /> Back to marketplace</Link>
      {error && <div className="flex items-center gap-2 rounded-lg border border-red-900/60 bg-red-950/30 px-3 py-2 text-xs text-red-300"><AlertCircle className="h-4 w-4 shrink-0" />{error}</div>}
      {notice && <div className="rounded-lg border border-emerald-900/60 bg-emerald-950/30 px-3 py-2 text-xs text-emerald-300">{notice}</div>}
      {loading ? <p className="flex items-center gap-2 text-xs text-neutral-400"><Loader2 className="h-4 w-4 animate-spin" /> Loading resource…</p>
        : !resource ? <p className="text-sm text-neutral-400">Resource not found or not published.</p> : <>
      <header className="space-y-1 px-1">
        <h2 className="text-xl font-black uppercase font-mono tracking-tight text-neutral-100">{resource.name}</h2>
        <p className="text-xs text-neutral-400">{resource.category} · by {resource.creator?.display_name ?? "unknown creator"}{resource.creator?.is_verified ? " (verified creator)" : ""} · {priceLabel(resource)} · {resource.installations ?? 0} installations</p>
        <p className="text-[11px] text-neutral-500">{resource.rating_sufficient && typeof resource.rating === "number" ? `${Number(resource.rating).toFixed(1)} / 5 average (${resource.review_count} reviews)` : `No rating yet (${resource.review_count ?? 0} reviews — ratings appear at 3+)`} · License: {resource.license ?? "—"} · Capabilities: {(resource.required_capabilities ?? []).join(", ") || "—"}</p>
      </header>
      <div className="grid gap-6 lg:grid-cols-2">
        <Card className="border-neutral-800 bg-neutral-950/40"><CardHeader><CardTitle className="text-sm">About</CardTitle><CardDescription className="text-xs">Install scope and access. Payloads are served only after entitlement checks.</CardDescription></CardHeader>
          <CardContent className="space-y-3">
            <p className="text-sm text-neutral-300">{resource.description}</p>
            {Array.isArray(resource.tags) && resource.tags.length > 0 && <p className="text-[11px] text-neutral-500">Tags: {resource.tags.join(", ")}</p>}
            <p className="text-xs text-neutral-400">Access: {access?.allowed ? <span className="text-emerald-400">allowed ({access.basis})</span> : <span className="text-amber-300">not yet entitled ({access?.basis ?? "unknown"})</span>}</p>
            <div><Label>Install into</Label><select className={selectClass} value={workspaceId} onChange={(e) => setWorkspaceId(e.target.value)}><option value="">Personal library</option>{workspaces.map((w) => <option key={w.workspace_id} value={w.workspace_id}>{w.name} ({w.kind})</option>)}</select></div>
            <div className="flex flex-wrap gap-2">
              <Button size="sm" disabled={busy !== null || !access?.allowed} onClick={() => void act("install", async () => { await fetchJson(`/api/studio/marketplace/resources/${resource.id}/install`, { method: "POST", body: JSON.stringify({ workspace_id: workspaceId || null }) }); setNotice(`Installed ${resource.name}. Apply it from the Studio editor or agent templates.`); })}>{busy === "install" ? "Installing…" : "Install"}</Button>
              {resource.pricing_model === "one_time" && <Button size="sm" variant="outline" disabled={busy !== null} onClick={() => void act("buy", async () => { const r = await fetchJson(`/api/studio/marketplace/resources/${resource.id}/purchase`, { method: "POST", body: JSON.stringify({ workspace_id: workspaceId || null }) }); if (r.already_purchased) { setNotice("Already purchased in this scope."); await load(workspaceId); return; } if (r.authorizationUrl) window.location.href = r.authorizationUrl; })}>Buy — {priceLabel(resource)}</Button>}
              {!access?.allowed && resource.pricing_model === "subscription_included" && <span className="text-[11px] text-neutral-500">Requires an eligible paid plan.</span>}
              {!access?.allowed && resource.pricing_model === "one_time" && <span className="text-[11px] text-neutral-500">Checkout requires a configured payment provider; access activates only after server-side verification.</span>}
            </div>
            {data.preview && <div><p className="text-xs font-semibold text-neutral-200">Preview {data.preview.full ? "(entitled — full values)" : "(field names only until entitled)"}</p><ul className="mt-1 list-disc space-y-0.5 pl-4 text-[11px] text-neutral-400">{(data.preview.lines ?? []).map((l: string) => <li key={l}>{l}</li>)}</ul></div>}
          </CardContent></Card>
        <Card className="border-neutral-800 bg-neutral-950/40"><CardHeader><CardTitle className="text-sm">Versions</CardTitle><CardDescription className="text-xs">Installations pin an exact version; updates and rollbacks are explicit.</CardDescription></CardHeader>
          <CardContent className="space-y-2">
            {(data.versions ?? []).length === 0 ? <p className="text-sm text-neutral-400">No published versions.</p> : (data.versions ?? []).map((v: any) => (
              <div key={v.id} className="rounded-lg border border-neutral-800 bg-neutral-900/50 px-3 py-2">
                <p className="text-sm text-neutral-100">v{v.version} <span className="text-[10px] text-neutral-500">{v.status}{v.published_at ? ` · ${new Date(v.published_at).toLocaleDateString()}` : ""}</span></p>
                {v.changelog && <p className="text-[11px] text-neutral-400">{v.changelog}</p>}
                <p className="text-[10px] text-neutral-500">Compatibility: min client v{v.compatibility?.min_client_version ?? "—"} · sha256 {String(v.payload_sha256 ?? "").slice(0, 12)}…</p>
                <Button size="sm" variant="outline" className="mt-1" disabled={busy !== null || !access?.allowed} onClick={() => void act(`install:${v.id}`, async () => { await fetchJson(`/api/studio/marketplace/resources/${resource.id}/install`, { method: "POST", body: JSON.stringify({ workspace_id: workspaceId || null, version_id: v.id }) }); setNotice(`Installed v${v.version}.`); })}>Install v{v.version}</Button>
              </div>))}
          </CardContent></Card>
      </div>
      <Card className="border-neutral-800 bg-neutral-950/40"><CardHeader><CardTitle className="text-sm">Reviews</CardTitle><CardDescription className="text-xs">One review per user. Verified badges come from completed purchase records only.</CardDescription></CardHeader>
        <CardContent className="space-y-3">
          {(data.reviews ?? []).length === 0 ? <p className="text-sm text-neutral-400">No published reviews yet.</p> : (data.reviews ?? []).map((r: any) => (
            <div key={r.id} className="rounded-lg border border-neutral-800 bg-neutral-900/50 px-3 py-2">
              <p className="text-xs text-neutral-200">{r.rating} / 5 {r.purchase_id && <span className="text-emerald-400">· verified purchase</span>} <span className="text-neutral-500">· {new Date(r.created_at).toLocaleDateString()}</span></p>
              {r.body && <p className="mt-1 text-xs text-neutral-300">{r.body}</p>}
              {r.creator_response && <p className="mt-1 text-[11px] text-neutral-400">Creator response: {r.creator_response}</p>}
              <div className="mt-1 flex flex-wrap gap-2">
                <button className="text-[11px] text-neutral-500 hover:underline" disabled={busy !== null} onClick={() => void act(`report:${r.id}`, async () => { await fetchJson(`/api/studio/marketplace/reviews/${r.id}`, { method: "POST", body: JSON.stringify({ action: "report" }) }); setNotice("Review reported for moderation."); })}>Report</button>
                {access?.basis === "creator_owner" && <span className="flex items-center gap-1"><Input className="h-6 w-48 text-[11px]" placeholder="Creator response" value={responses[r.id] ?? ""} onChange={(e) => setResponses((p) => ({ ...p, [r.id]: e.target.value }))} /><button className="text-[11px] text-emerald-400 hover:underline" disabled={busy !== null || !(responses[r.id] ?? "").trim()} onClick={() => void act(`respond:${r.id}`, async () => { await fetchJson(`/api/studio/marketplace/reviews/${r.id}`, { method: "POST", body: JSON.stringify({ action: "respond", response: responses[r.id] }) }); setNotice("Response posted."); await load(workspaceId); })}>Respond</button></span>}
              </div>
            </div>))}
          <div className="border-t border-neutral-800 pt-3 space-y-2">
            <p className="text-xs font-semibold text-neutral-200">Write a review</p>
            <p className="text-[11px] text-neutral-500">Available after you install or purchase this resource.</p>
            <div className="flex flex-wrap items-center gap-2">
              <select aria-label="Rating" className={selectClass} style={{ width: 90 }} value={rating} onChange={(e) => setRating(e.target.value)}>{[5,4,3,2,1].map((n) => <option key={n} value={n}>{n} / 5</option>)}</select>
              <Input className="flex-1" placeholder="What worked well?" value={reviewBody} onChange={(e) => setReviewBody(e.target.value)} maxLength={1000} />
              <Button size="sm" disabled={busy !== null} onClick={() => void act("review", async () => { const r = await fetchJson("/api/studio/marketplace/reviews", { method: "POST", body: JSON.stringify({ resource_id: resource.id, rating: Number(rating), body: reviewBody || undefined }) }); setNotice(r.verified_purchase ? "Review saved (verified purchase)." : "Review saved."); setReviewBody(""); await load(workspaceId); })}>Save review</Button>
            </div>
          </div>
        </CardContent></Card>
        </>}
    </div>
  );
}
