"use client";

import { useCallback, useEffect, useState } from "react";
import Link from "next/link";
import { AlertCircle, Loader2, RefreshCw, Store } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { formatMinorUnits } from "@/lib/billing/policy";
import { RESOURCE_CATEGORIES, STUDIO_APPLIABLE_CATEGORIES, validateResourcePayload } from "@/lib/marketplace/policy";
import { fetchMyWorkspaces, getSelectedWorkspaceId, type WorkspaceSummary } from "@/lib/workspaces/client";

const selectClass = "w-full rounded-md border border-neutral-800 bg-neutral-900 px-2 py-1.5 text-xs text-neutral-100 focus:outline-none focus:ring-1 focus:ring-emerald-500";

async function fetchJson(url: string, init?: RequestInit): Promise<any> {
  const res = await fetch(url, { ...init, headers: { "Content-Type": "application/json", ...(init?.headers ?? {}) }, cache: "no-store" });
  const payload: any = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(payload?.error?.message ?? payload?.error ?? `Request failed (${res.status}).`);
  return payload;
}
function priceLabel(r: any): string {
  if (r.pricing_model === "free") return "Free";
  if (r.pricing_model === "subscription_included") return "Included with eligible plans";
  if (typeof r.price_minor !== "number") return "Price not configured";
  try { return formatMinorUnits(r.price_minor, typeof r.currency === "string" ? r.currency : "NGN"); } catch { return `${r.price_minor} ${r.currency ?? ""}`; }
}
function ratingLabel(r: any): string {
  if (r.rating_sufficient && typeof r.rating === "number") return `${r.rating.toFixed(1)} / 5 (${r.review_count} reviews)`;
  return `No rating yet (${r.review_count ?? 0} review${(r.review_count ?? 0) === 1 ? "" : "s"})`;
}

export function MarketplaceDashboard() {
  const [resources, setResources] = useState<any[]>([]);
  const [search, setSearch] = useState(""); const [category, setCategory] = useState(""); const [pricing, setPricing] = useState(""); const [sort, setSort] = useState("featured");
  const [workspaces, setWorkspaces] = useState<WorkspaceSummary[]>([]); const [workspaceId, setWorkspaceId] = useState("");
  const [installations, setInstallations] = useState<any[]>([]); const [purchases, setPurchases] = useState<any[]>([]);
  const [versionsByResource, setVersionsByResource] = useState<Record<string, any[]>>({});
  const [creatorData, setCreatorData] = useState<any>(null); const [adminQueue, setAdminQueue] = useState<any>(null);
  const [loading, setLoading] = useState(true); const [error, setError] = useState<string | null>(null); const [notice, setNotice] = useState<string | null>(null); const [busy, setBusy] = useState<string | null>(null);
  const [creatorSlug, setCreatorSlug] = useState(""); const [creatorName, setCreatorName] = useState(""); const [creatorBio, setCreatorBio] = useState("");
  const [resSlug, setResSlug] = useState(""); const [resName, setResName] = useState(""); const [resDesc, setResDesc] = useState(""); const [resCategory, setResCategory] = useState<string>("editing_preset");
  const [resPricing, setResPricing] = useState("free"); const [resPriceMajor, setResPriceMajor] = useState(""); const [resCurrency, setResCurrency] = useState("NGN"); const [resLicense, setResLicense] = useState(""); const [resAttest, setResAttest] = useState(false); const [resTags, setResTags] = useState("");
  const [verResourceId, setVerResourceId] = useState(""); const [verNumber, setVerNumber] = useState("1.0.0"); const [verPayload, setVerPayload] = useState('{\n  "captionStyle": "karaoke"\n}'); const [verChangelog, setVerChangelog] = useState("");
  const [refundPurchaseId, setRefundPurchaseId] = useState("");

  const loadLibrary = useCallback(async (ws: string) => {
    const qs = ws ? `?workspace_id=${encodeURIComponent(ws)}` : "";
    const [inst, pur] = await Promise.all([
      fetchJson(`/api/studio/marketplace/installations${qs}`).catch(() => ({ installations: [] })),
      fetchJson(`/api/studio/marketplace/purchases${qs}`).catch(() => ({ purchases: [] })),
    ]);
    setInstallations(inst.installations ?? []); setPurchases(pur.purchases ?? []);
  }, []);

  const load = useCallback(async () => {
    setLoading(true);
    try {
      const params = new URLSearchParams();
      if (search.trim()) params.set("search", search.trim());
      if (category) params.set("category", category);
      if (pricing) params.set("pricing", pricing);
      params.set("sort", sort); params.set("limit", "100");
      const data = await fetchJson(`/api/studio/marketplace/resources?${params.toString()}`);
      setResources(data.resources ?? []); setError(null);
    } catch (err) { setError(err instanceof Error ? err.message : "Could not load marketplace resources."); }
    finally { setLoading(false); }
  }, [search, category, pricing, sort]);

  useEffect(() => { void load(); }, [load]);
  useEffect(() => { void loadLibrary(workspaceId); }, [workspaceId, loadLibrary]);
  useEffect(() => {
    fetchMyWorkspaces().then((r) => { setWorkspaces(r.workspaces ?? []); const sel = getSelectedWorkspaceId(); if (sel && (r.workspaces ?? []).some((w) => w.workspace_id === sel)) setWorkspaceId(sel); }).catch(() => setWorkspaces([]));
    fetchJson("/api/studio/marketplace/creator").then(setCreatorData).catch(() => setCreatorData(null));
    fetchJson("/api/studio/marketplace/admin").then(setAdminQueue).catch(() => setAdminQueue(null));
  }, []);
  // Provider return: verify server-side; browser redirect alone never grants access.
  useEffect(() => {
    const params = new URLSearchParams(window.location.search);
    const reference = params.get("reference") ?? params.get("tx_ref");
    if (!reference || !reference.startsWith("mp_")) return;
    (async () => {
      try { const r = await fetchJson("/api/studio/marketplace/purchases/verify", { method: "POST", body: JSON.stringify({ reference }) }); setNotice(r.purchase?.status === "completed" ? "Purchase verified. You can now install this resource." : `Provider reports status "${r.purchase?.status ?? "unknown"}"; no access was granted.`); }
      catch (err) { setNotice(err instanceof Error ? `Purchase verification did not complete: ${err.message}` : "Purchase verification did not complete."); }
      finally { params.delete("reference"); params.delete("tx_ref"); window.history.replaceState({}, "", `${window.location.pathname}?${params.toString()}`); void loadLibrary(workspaceId); void load(); }
    })();
  }, [load, loadLibrary, workspaceId]);

  async function act(label: string, fn: () => Promise<void>) {
    setBusy(label); setError(null); setNotice(null);
    try { await fn(); } catch (err) { setError(err instanceof Error ? err.message : "Action failed."); } finally { setBusy(null); }
  }
  async function install(resource: any) {
    await act(`install:${resource.id}`, async () => {
      const r = await fetchJson(`/api/studio/marketplace/resources/${resource.id}/install`, { method: "POST", body: JSON.stringify({ workspace_id: workspaceId || null }) });
      setNotice(`Installed ${resource.name}${r.installation?.version_id ? "" : ""}.`); await loadLibrary(workspaceId);
    });
  }
  async function buy(resource: any) {
    await act(`buy:${resource.id}`, async () => {
      const r = await fetchJson(`/api/studio/marketplace/resources/${resource.id}/purchase`, { method: "POST", body: JSON.stringify({ workspace_id: workspaceId || null }) });
      if (r.already_purchased) { setNotice("This resource is already purchased in this scope. Install it from its detail page."); return; }
      if (typeof r.authorizationUrl === "string" && r.authorizationUrl) { window.location.href = r.authorizationUrl; return; }
      setNotice("Checkout started but no authorization URL was returned.");
    });
  }
  async function manage(inst: any, action: string, versionId?: string) {
    await act(`${action}:${inst.installation_id}`, async () => {
      await fetchJson(`/api/studio/marketplace/installations/${inst.installation_id}`, { method: "POST", body: JSON.stringify({ action, version_id: versionId }) });
      setNotice(action === "uninstall" ? `Uninstalled ${inst.resource?.name ?? "resource"}.` : `${action === "update" ? "Updated" : "Rolled back"} ${inst.resource?.name ?? "resource"}.`);
      await loadLibrary(workspaceId);
    });
  }
  async function loadVersions(resourceId: string) {
    if (versionsByResource[resourceId]) return;
    try { const r = await fetchJson(`/api/studio/marketplace/resources/${resourceId}/versions`); setVersionsByResource((p) => ({ ...p, [resourceId]: r.versions ?? [] })); } catch { setVersionsByResource((p) => ({ ...p, [resourceId]: [] })); }
  }

  return (
    <div className="space-y-6">
      <header className="flex flex-wrap items-start justify-between gap-3 px-1">
        <div className="space-y-1">
          <h2 className="flex items-center gap-2 text-xl font-black uppercase font-mono tracking-tight text-neutral-100"><Store className="h-5 w-5 text-emerald-400" /> Marketplace</h2>
          <p className="text-xs text-neutral-400">Reusable presets, Brand Kits, workflow templates and more. Payloads are validated data — never executable code. Studio-applicable: {STUDIO_APPLIABLE_CATEGORIES.join(", ")}.</p>
        </div>
        <div className="flex items-center gap-2">
          <select aria-label="Library scope" className={selectClass} value={workspaceId} onChange={(e) => setWorkspaceId(e.target.value)}>
            <option value="">Personal library</option>
            {workspaces.map((w) => <option key={w.workspace_id} value={w.workspace_id}>{w.name} ({w.kind})</option>)}
          </select>
          <Button variant="outline" size="sm" onClick={() => { void load(); void loadLibrary(workspaceId); }}><RefreshCw className="mr-1 h-3 w-3" /> Refresh</Button>
        </div>
      </header>
      {error && <div className="flex items-center gap-2 rounded-lg border border-red-900/60 bg-red-950/30 px-3 py-2 text-xs text-red-300"><AlertCircle className="h-4 w-4 shrink-0" />{error}</div>}
      {notice && <div className="rounded-lg border border-emerald-900/60 bg-emerald-950/30 px-3 py-2 text-xs text-emerald-300">{notice}</div>}

      <Card className="border-neutral-800 bg-neutral-950/40"><CardHeader><CardTitle className="text-sm">Discover resources</CardTitle><CardDescription className="text-xs">Installs into: {workspaceId ? "selected workspace" : "personal library"}. Only real counts are shown.</CardDescription></CardHeader>
        <CardContent className="space-y-3">
          <div className="grid gap-2 sm:grid-cols-4">
            <Input placeholder="Search name or description…" value={search} onChange={(e) => setSearch(e.target.value)} />
            <select aria-label="Category" className={selectClass} value={category} onChange={(e) => setCategory(e.target.value)}><option value="">All categories</option>{RESOURCE_CATEGORIES.map((c) => <option key={c} value={c}>{c}</option>)}</select>
            <select aria-label="Pricing" className={selectClass} value={pricing} onChange={(e) => setPricing(e.target.value)}><option value="">Any pricing</option><option value="free">Free</option><option value="one_time">One-time purchase</option><option value="subscription_included">Subscription-included</option></select>
            <select aria-label="Sort" className={selectClass} value={sort} onChange={(e) => setSort(e.target.value)}><option value="featured">Featured</option><option value="popular">Most installed</option><option value="trending">Trending (30d installs)</option><option value="recent">Recently published</option><option value="name">Name</option></select>
          </div>
          {loading ? <p className="flex items-center gap-2 text-xs text-neutral-400"><Loader2 className="h-4 w-4 animate-spin" /> Loading resources…</p>
            : resources.length === 0 ? <p className="text-sm text-neutral-400">No published resources match these filters.{error ? "" : " If you just applied the Phase 14 migration, official resources are seeded; otherwise nothing is published yet."}</p>
            : <div className="grid gap-3 md:grid-cols-2 xl:grid-cols-3">{resources.map((r: any) => (
              <div key={r.id} className="rounded-lg border border-neutral-800 bg-neutral-900/50 px-3 py-3 space-y-2">
                <div className="flex items-start justify-between gap-2"><p className="text-sm font-semibold text-neutral-100">{r.name}</p>{r.featured && <span className="text-[10px] uppercase text-emerald-400">Featured</span>}</div>
                <p className="text-[11px] text-neutral-500">{r.category} · by {r.creator?.display_name ?? "unknown creator"}{r.creator?.is_verified ? " (verified)" : ""}</p>
                <p className="line-clamp-3 text-xs text-neutral-400">{r.description}</p>
                <p className="text-[11px] text-neutral-500">{priceLabel(r)} · {r.installations ?? 0} installations · {ratingLabel(r)}</p>
                <div className="flex flex-wrap gap-2">
                  <Link href={`/dashboard/marketplace/${r.id}`} className="text-xs text-emerald-400 hover:underline">Details &amp; reviews</Link>
                  {r.pricing_model === "one_time"
                    ? <Button size="sm" disabled={busy !== null} onClick={() => void buy(r)}>{busy === `buy:${r.id}` ? "Starting checkout…" : "Buy"}</Button>
                    : <Button size="sm" variant="outline" disabled={busy !== null} onClick={() => void install(r)}>{busy === `install:${r.id}` ? "Installing…" : "Install"}</Button>}
                </div>
              </div>))}</div>}
        </CardContent></Card>

      <Card className="border-neutral-800 bg-neutral-950/40"><CardHeader><CardTitle className="text-sm">Your library {workspaceId ? "(workspace)" : "(personal)"}</CardTitle><CardDescription className="text-xs">Updates and rollbacks are explicit and version-pinned. Uninstalling never deletes your projects.</CardDescription></CardHeader>
        <CardContent className="space-y-3">
          {installations.length === 0 ? <p className="text-sm text-neutral-400">Nothing installed in this scope yet.</p> : installations.map((inst: any) => (
            <div key={inst.installation_id} className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-neutral-800 bg-neutral-900/50 px-3 py-2">
              <div><p className="text-sm text-neutral-100">{inst.resource?.name ?? inst.resource_id}</p><p className="text-[11px] text-neutral-500">v{inst.installed_version ?? "?"} installed{inst.latest_version ? ` · latest v${inst.latest_version}` : ""}{inst.update_available ? " · update available" : ""}</p></div>
              <div className="flex flex-wrap items-center gap-2">
                {inst.update_available && <Button size="sm" disabled={busy !== null} onClick={() => void manage(inst, "update")}>Update</Button>}
                <Button size="sm" variant="outline" disabled={busy !== null} onClick={() => void loadVersions(String(inst.resource_id))}>Versions</Button>
                <Button size="sm" variant="outline" disabled={busy !== null} onClick={() => void manage(inst, "uninstall")}>Uninstall</Button>
              </div>
              {versionsByResource[String(inst.resource_id)] && <div className="w-full flex flex-wrap gap-2">{(versionsByResource[String(inst.resource_id)] ?? []).map((v: any) => (
                <span key={v.id} className="flex items-center gap-1 text-[11px] text-neutral-400">v{v.version}{v.version !== inst.installed_version && <button className="text-emerald-400 hover:underline" disabled={busy !== null} onClick={() => void manage(inst, "rollback", v.id)}>roll back</button>}</span>))}</div>}
            </div>))}
          {purchases.length > 0 && <div><p className="mb-1 text-xs font-semibold uppercase tracking-wide text-neutral-500">Purchase history</p>{purchases.map((p: any) => (
            <p key={p.id} className="text-xs text-neutral-400">{p.resource?.name ?? p.resource_id} — {p.status} · {typeof p.amount_minor === "number" ? `${p.amount_minor} ${p.currency ?? ""} (minor units)` : "—"} · {new Date(p.created_at).toLocaleDateString()}</p>))}</div>}
        </CardContent></Card>

      <div className="grid gap-6 lg:grid-cols-2">
        <Card className="border-neutral-800 bg-neutral-950/40"><CardHeader><CardTitle className="text-sm">Creator portal</CardTitle><CardDescription className="text-xs">Submissions enter moderation before publication. You must attest distribution rights.</CardDescription></CardHeader>
          <CardContent className="space-y-3">
            {!creatorData?.creator ? <>
              <div><Label>Creator slug</Label><Input value={creatorSlug} onChange={(e) => setCreatorSlug(e.target.value)} placeholder="your-slug" /></div>
              <div><Label>Display name</Label><Input value={creatorName} onChange={(e) => setCreatorName(e.target.value)} /></div>
              <div><Label>Bio (optional)</Label><Input value={creatorBio} onChange={(e) => setCreatorBio(e.target.value)} /></div>
              <Button size="sm" disabled={busy !== null || !creatorSlug.trim() || !creatorName.trim()} onClick={() => void act("creator", async () => { await fetchJson("/api/studio/marketplace/creator", { method: "POST", body: JSON.stringify({ slug: creatorSlug, display_name: creatorName, bio: creatorBio || undefined }) }); setNotice("Creator profile created."); const d = await fetchJson("/api/studio/marketplace/creator").catch(() => null); if (d) setCreatorData(d); })}>Register creator profile</Button>
            </> : <>
              <p className="text-xs text-neutral-400">Creator: <strong className="text-neutral-100">{creatorData.creator.display_name}</strong> ({creatorData.creator.slug}) · {creatorData.analytics?.total_installations ?? 0} installations · {creatorData.analytics?.completed_purchases ?? 0} completed purchases · creator revenue (minor units, by currency): {JSON.stringify(creatorData.analytics?.creator_revenue_minor_by_currency ?? {})}</p>
              <p className="text-[11px] text-neutral-500">{creatorData.analytics?.payouts}</p>
              <div className="grid gap-2 sm:grid-cols-2">
                <div><Label>Resource slug</Label><Input value={resSlug} onChange={(e) => setResSlug(e.target.value)} placeholder="my-preset" /></div>
                <div><Label>Name</Label><Input value={resName} onChange={(e) => setResName(e.target.value)} /></div>
              </div>
              <div><Label>Description</Label><Input value={resDesc} onChange={(e) => setResDesc(e.target.value)} /></div>
              <div><Label>Tags (comma separated)</Label><Input value={resTags} onChange={(e) => setResTags(e.target.value)} /></div>
              <div className="grid gap-2 sm:grid-cols-3">
                <div><Label>Category</Label><select className={selectClass} value={resCategory} onChange={(e) => setResCategory(e.target.value)}>{RESOURCE_CATEGORIES.map((c) => <option key={c} value={c}>{c}</option>)}</select></div>
                <div><Label>Pricing</Label><select className={selectClass} value={resPricing} onChange={(e) => setResPricing(e.target.value)}><option value="free">Free</option><option value="one_time">One-time</option><option value="subscription_included">Subscription-included</option></select></div>
                <div><Label>Currency</Label><Input value={resCurrency} onChange={(e) => setResCurrency(e.target.value)} /></div>
              </div>
              {resPricing === "one_time" && <div><Label>Price in integer minor units (e.g. 50000 = ₦500.00)</Label><Input inputMode="numeric" value={resPriceMajor} onChange={(e) => setResPriceMajor(e.target.value.replace(/[^0-9]/g, ""))} placeholder="50000" /></div>}
              <div><Label>License statement</Label><Input value={resLicense} onChange={(e) => setResLicense(e.target.value)} placeholder="e.g. MIT — my own work" /></div>
              <label className="flex items-start gap-2 text-xs text-neutral-300"><input type="checkbox" checked={resAttest} onChange={(e) => setResAttest(e.target.checked)} className="mt-0.5 accent-emerald-500" /> I own or hold distribution rights for this resource.</label>
              <Button size="sm" disabled={busy !== null} onClick={() => void act("submit-resource", async () => {
                const priceMinor = resPricing === "one_time" ? Number.parseInt(resPriceMajor, 10) : null;
                if (resPricing === "one_time" && (!Number.isFinite(priceMinor as number) || (priceMinor as number) <= 0)) throw new Error("Enter a positive price for a one-time resource.");
                const r = await fetchJson("/api/studio/marketplace/submissions", { method: "POST", body: JSON.stringify({ action: "resource", slug: resSlug, name: resName, description: resDesc, category: resCategory, tags: resTags.split(",").map((s) => s.trim()).filter(Boolean), pricing_model: resPricing, price_minor: priceMinor, currency: resCurrency, license: resLicense, attestation: resAttest }) });
                setNotice(`Resource submitted as draft: ${r.resource?.slug}. Now submit a version below.`); const d = await fetchJson("/api/studio/marketplace/creator").catch(() => null); if (d) setCreatorData(d);
              })}>Submit resource (draft)</Button>
              <div className="border-t border-neutral-800 pt-3 space-y-2">
                <p className="text-xs font-semibold text-neutral-200">Submit a version for moderation</p>
                <select aria-label="Version resource" className={selectClass} value={verResourceId} onChange={(e) => setVerResourceId(e.target.value)}><option value="">Choose your resource…</option>{(creatorData.resources ?? []).map((r: any) => <option key={r.id} value={r.id}>{r.slug} ({r.status})</option>)}</select>
                <div><Label>Version (semver)</Label><Input value={verNumber} onChange={(e) => setVerNumber(e.target.value)} /></div>
                <div><Label>Payload JSON (validated data only — no code)</Label><textarea className="w-full rounded-md border border-neutral-800 bg-neutral-900 px-2 py-1.5 text-xs text-neutral-100" rows={6} value={verPayload} onChange={(e) => setVerPayload(e.target.value)} /></div>
                <div><Label>Changelog</Label><Input value={verChangelog} onChange={(e) => setVerChangelog(e.target.value)} /></div>
                <Button size="sm" variant="outline" disabled={busy !== null} onClick={() => void act("submit-version", async () => {
                  let payload: unknown; try { payload = JSON.parse(verPayload); } catch { throw new Error("Payload must be valid JSON."); }
                  const res = (creatorData.resources ?? []).find((r: any) => r.id === verResourceId);
                  const v = validateResourcePayload(res?.category ?? resCategory, payload);
                  if (!v.ok) throw new Error(`Payload validation failed: ${v.errors.join("; ")}`);
                  await fetchJson("/api/studio/marketplace/submissions", { method: "POST", body: JSON.stringify({ action: "version", resource_id: verResourceId, version: verNumber, payload, changelog: verChangelog || undefined }) });
                  setNotice("Version submitted for moderation."); const d = await fetchJson("/api/studio/marketplace/creator").catch(() => null); if (d) setCreatorData(d);
                })}>Submit version</Button>
              </div>
              {(creatorData.resources ?? []).length > 0 && <div className="space-y-1">{(creatorData.resources ?? []).map((r: any) => (
                <div key={r.id} className="flex items-center justify-between gap-2 text-xs text-neutral-300"><span>{r.slug} — {r.status} · {r.installations ?? 0} installs</span>{r.status !== "withdrawn" && <button className="text-red-400 hover:underline" disabled={busy !== null} onClick={() => void act(`withdraw:${r.id}`, async () => { await fetchJson("/api/studio/marketplace/submissions", { method: "POST", body: JSON.stringify({ action: "withdraw", resource_id: r.id }) }); setNotice("Resource withdrawn (existing installations keep their pinned access)."); const d = await fetchJson("/api/studio/marketplace/creator").catch(() => null); if (d) setCreatorData(d); void load(); })}>Withdraw</button>}</div>))}</div>}
            </>}
          </CardContent></Card>

        <Card className="border-neutral-800 bg-neutral-950/40"><CardHeader><CardTitle className="text-sm">Moderation (administrators only)</CardTitle><CardDescription className="text-xs">Configure MARKETPLACE_ADMIN_EMAILS or BILLING_ADMIN_EMAILS on the server. This panel appears only when the queue loads.</CardDescription></CardHeader>
          <CardContent className="space-y-3">
            {!adminQueue ? <p className="text-xs text-neutral-500">Not an administrator, or moderation queue unavailable.</p> : <>
              <p className="text-xs text-neutral-400">{(adminQueue.pending_versions ?? []).length} pending version(s), {(adminQueue.reported_reviews ?? []).length} reported review(s).</p>
              {(adminQueue.pending_versions ?? []).map((v: any) => (
                <div key={v.id} className="rounded-lg border border-neutral-800 bg-neutral-900/50 px-3 py-2 text-xs">
                  <p className="text-neutral-200">{v.marketplace_resources?.slug ?? v.resource_id} v{v.version} — {v.status}</p>
                  <div className="mt-1 flex gap-2">
                    <Button size="sm" disabled={busy !== null} onClick={() => void act(`approve:${v.id}`, async () => { await fetchJson("/api/studio/marketplace/admin", { method: "POST", body: JSON.stringify({ action: "approve_version", version_id: v.id }) }); setNotice("Version approved and published."); setAdminQueue(await fetchJson("/api/studio/marketplace/admin")); void load(); })}>Approve &amp; publish</Button>
                    <Button size="sm" variant="outline" disabled={busy !== null} onClick={() => void act(`reject:${v.id}`, async () => { await fetchJson("/api/studio/marketplace/admin", { method: "POST", body: JSON.stringify({ action: "reject_version", version_id: v.id }) }); setNotice("Version rejected."); setAdminQueue(await fetchJson("/api/studio/marketplace/admin")); })}>Reject</Button>
                  </div>
                </div>))}
              {(adminQueue.reported_reviews ?? []).map((r: any) => (
                <div key={r.id} className="flex items-center justify-between gap-2 rounded-lg border border-neutral-800 bg-neutral-900/50 px-3 py-2 text-xs"><span className="text-neutral-300">Reported review: “{(r.body ?? "").slice(0, 80)}”</span><Button size="sm" variant="outline" disabled={busy !== null} onClick={() => void act(`hide:${r.id}`, async () => { await fetchJson("/api/studio/marketplace/admin", { method: "POST", body: JSON.stringify({ action: "hide_review", review_id: r.id }) }); setAdminQueue(await fetchJson("/api/studio/marketplace/admin")); })}>Hide review</Button></div>))}
              <div className="flex gap-2"><Input placeholder="Purchase ID to refund" value={refundPurchaseId} onChange={(e) => setRefundPurchaseId(e.target.value)} /><Button size="sm" variant="outline" disabled={busy !== null || !refundPurchaseId.trim()} onClick={() => void act("refund", async () => { await fetchJson("/api/studio/marketplace/admin", { method: "POST", body: JSON.stringify({ action: "refund_purchase", purchase_id: refundPurchaseId }) }); setNotice("Refund completed via provider; installations in that scope were revoked."); setRefundPurchaseId(""); })}>Refund</Button></div>
              <p className="text-[11px] text-neutral-500">Refunds use the configured provider adapter (Paystack). Creator payouts are not implemented — revenue is ledgered per purchase only.</p>
            </>}
          </CardContent></Card>
      </div>
    </div>
  );
}
