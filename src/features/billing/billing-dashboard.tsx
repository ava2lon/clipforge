"use client";

import { useCallback, useEffect, useState } from "react";
import { AlertCircle, CreditCard, Loader2, RefreshCw, ShieldCheck } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Progress } from "@/components/ui/progress";
import { formatMinorUnits, type BillingInterval } from "@/lib/billing/policy";
import { fetchMyWorkspaces, type WorkspaceSummary } from "@/lib/workspaces/client";

const selectClass = "w-full rounded-md border border-neutral-800 bg-neutral-900 px-2 py-1.5 text-xs text-neutral-100 focus:outline-none focus:ring-1 focus:ring-emerald-500";

async function fetchJson(url: string, init?: RequestInit): Promise<any> {
  const res = await fetch(url, { ...init, headers: { "Content-Type": "application/json", ...(init?.headers ?? {}) }, cache: "no-store" });
  const payload: any = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(payload?.error?.message ?? payload?.error ?? `Request failed (${res.status}).`);
  return payload;
}

function money(minor: unknown, currency: unknown): string {
  if (typeof minor !== "number" || !Number.isInteger(minor)) return "—";
  try { return formatMinorUnits(minor, typeof currency === "string" ? currency : "NGN"); } catch { return "—"; }
}

function entitlementLabel(key: string): string {
  return key.replace(/_/g, " ").replace(/\b\w/g, (c) => c.toUpperCase());
}

export function BillingDashboard() {
  const [overview, setOverview] = useState<any>(null);
  const [admin, setAdmin] = useState<any>(null);
  const [workspaces, setWorkspaces] = useState<WorkspaceSummary[]>([]);
  const [workspaceId, setWorkspaceId] = useState("");
  const [interval, setInterval] = useState<BillingInterval>("monthly");
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [busy, setBusy] = useState<string | null>(null);
  const [downgradePlan, setDowngradePlan] = useState("");
  const [cfgPlan, setCfgPlan] = useState("creator");
  const [cfgMonthly, setCfgMonthly] = useState("");
  const [cfgAnnual, setCfgAnnual] = useState("");
  const [cfgCurrency, setCfgCurrency] = useState("NGN");
  const [grantUser, setGrantUser] = useState("");
  const [grantPlan, setGrantPlan] = useState("creator");
  const [refundTx, setRefundTx] = useState("");

  const load = useCallback(async () => {
    setLoading(true);
    try {
      const qs = workspaceId ? `?workspace_id=${encodeURIComponent(workspaceId)}` : "";
      const data = await fetchJson(`/api/studio/billing/overview${qs}`);
      setOverview(data);
      setError(null);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Could not load billing information.");
    } finally { setLoading(false); }
  }, [workspaceId]);

  useEffect(() => { void load(); }, [load]);
  useEffect(() => {
    fetchMyWorkspaces().then((r) => setWorkspaces(r.workspaces ?? [])).catch(() => setWorkspaces([]));
    fetchJson("/api/studio/billing/admin").then(setAdmin).catch(() => setAdmin(null));
  }, []);

  // Provider return: verify server-side; a browser redirect alone never activates.
  useEffect(() => {
    const params = new URLSearchParams(window.location.search);
    const reference = params.get("reference") ?? params.get("tx_ref");
    if (!reference || params.get("checkout") !== "return") return;
    (async () => {
      try {
        const result = await fetchJson("/api/studio/billing/verify", { method: "POST", body: JSON.stringify({ reference }) });
        setNotice(result.transaction?.status === "succeeded" ? "Payment verified and subscription updated." : `Payment provider reports status "${result.transaction?.status ?? "unknown"}"; no entitlement was activated.`);
      } catch (err) {
        setNotice(err instanceof Error ? `Payment verification did not complete: ${err.message}` : "Payment verification did not complete.");
      } finally {
        params.delete("reference"); params.delete("tx_ref"); params.delete("transaction_id");
        window.history.replaceState({}, "", `${window.location.pathname}?${params.toString()}`);
        void load();
      }
    })();
  }, [load]);

  async function act(label: string, fn: () => Promise<void>) {
    setBusy(label); setError(null); setNotice(null);
    try { await fn(); await load(); }
    catch (err) { setError(err instanceof Error ? err.message : "Action failed."); }
    finally { setBusy(null); }
  }

  function checkout(planKey: string) {
    return act(`checkout:${planKey}`, async () => {
      const result = await fetchJson("/api/studio/billing/checkout", {
        method: "POST",
        body: JSON.stringify({ plan_key: planKey, interval, workspace_id: workspaceId || null }),
      });
      if (typeof result.authorizationUrl !== "string") throw new Error("Provider did not return a checkout URL.");
      window.location.href = result.authorizationUrl;
    });
  }

  if (loading && !overview) {
    return <Card className="border-neutral-800 bg-neutral-950/40"><CardContent className="flex items-center gap-3 p-6 text-sm text-neutral-400"><Loader2 className="h-4 w-4 animate-spin" /> Loading billing information…</CardContent></Card>;
  }

  const subscription = overview?.subscription;
  const usage = overview?.usage;
  const plans: any[] = overview?.plans ?? [];
  const subscriptionPlans = plans.filter((p) => p.kind === "subscription");
  const topups = plans.filter((p) => p.kind === "topup");
  const providerReady = Boolean(overview?.providers?.checkout_available);
  const usagePct = usage && usage.monthly_processing_minutes ? Math.min(100, ((usage.period_used_minutes + usage.reserved_minutes) / Math.max(1, usage.monthly_processing_minutes)) * 100) : 0;
  const priceFor = (plan: any) => interval === "annual" ? plan.price_annual_minor : plan.price_monthly_minor;

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-start justify-between gap-3 px-1">
        <div>
          <h2 className="text-xl font-black uppercase font-mono tracking-tight text-neutral-100">Usage &amp; Billing</h2>
          <p className="text-xs text-neutral-400">Subscription, entitlements, metered usage, credits and invoices for your account{workspaceId ? " workspace" : ""}.</p>
        </div>
        <div className="flex items-end gap-2">
          <div>
            <Label className="text-[11px] text-neutral-400">Billing scope</Label>
            <select className={selectClass} value={workspaceId} onChange={(e) => setWorkspaceId(e.target.value)}>
              <option value="">Personal account</option>
              {workspaces.map((w) => <option key={w.workspace_id} value={w.workspace_id}>{w.name}</option>)}
            </select>
          </div>
          <Button variant="outline" size="sm" onClick={() => void load()} disabled={loading}><RefreshCw className="mr-1 h-3.5 w-3.5" /> Refresh</Button>
        </div>
      </div>

      {overview?.migration_pending && (
        <Card className="border-amber-500/20 bg-neutral-950/40"><CardContent className="flex items-start gap-3 p-4 text-sm text-neutral-300">
          <AlertCircle className="mt-0.5 h-4 w-4 shrink-0 text-amber-400" />
          <div><p className="font-semibold">Billing tables not installed yet</p>
          <p className="mt-1 text-xs text-neutral-500">An operator must apply <code>supabase/migrations/billing_phase13.sql</code> before plans and subscriptions activate. Your existing profile quota above keeps working unchanged.</p></div>
        </CardContent></Card>
      )}
      {error && <Card className="border-red-500/20 bg-neutral-950/40"><CardContent className="p-4 text-sm text-red-300">{error}</CardContent></Card>}
      {notice && <Card className="border-emerald-500/20 bg-neutral-950/40"><CardContent className="p-4 text-sm text-emerald-200">{notice}</CardContent></Card>}

      <div className="grid gap-4 md:grid-cols-3">
        <Card className="border-neutral-800 bg-neutral-950/40">
          <CardHeader className="pb-2"><CardDescription className="text-xs uppercase tracking-wide">Current plan</CardDescription></CardHeader>
          <CardContent>
            <p className="flex items-center gap-2 text-2xl font-bold text-neutral-100"><ShieldCheck className="h-5 w-5 text-neutral-500" />{overview?.plan?.name ?? overview?.profile?.plan ?? "—"}</p>
            <p className="mt-1 text-xs text-neutral-500">
              {subscription ? `${subscription.status} · ${subscription.interval} · provider ${subscription.provider}` : "No subscription record resolved."}
            </p>
            {subscription && <p className="mt-1 text-xs text-neutral-500">Period {new Date(subscription.current_period_start).toLocaleDateString()} – {new Date(subscription.current_period_end).toLocaleDateString()}{subscription.cancel_at_period_end ? " · cancels at period end" : ""}{subscription.pending_plan_key ? ` · downgrade to ${subscription.pending_plan_key} scheduled` : ""}</p>}
            {subscription?.status === "past_due" && <p className="mt-2 text-xs text-amber-300">Payment is past due. Entitlements continue only through the configured grace window; renew to avoid downgrade to Free.</p>}
          </CardContent>
        </Card>
        <Card className="border-neutral-800 bg-neutral-950/40">
          <CardHeader className="pb-2"><CardDescription className="text-xs uppercase tracking-wide">Processing this period</CardDescription></CardHeader>
          <CardContent>
            {usage ? (
              <>
                <p className="text-2xl font-bold text-neutral-100">{usage.monthly_processing_minutes === null ? "Unlimited" : `${usage.period_used_minutes} / ${usage.monthly_processing_minutes} min`}</p>
                <Progress value={usagePct} className="mt-3" />
                <p className="mt-2 text-xs text-neutral-500">Reserved {usage.reserved_minutes} min · Credits {usage.credit_balance_minutes} min{usage.remaining_minutes !== null ? ` · Remaining ${usage.remaining_minutes} min` : ""}</p>
                <p className="mt-1 text-[11px] text-neutral-600">{usage.storage_note}</p>
              </>
            ) : <p className="text-sm text-neutral-400">Usage unavailable while billing tables are pending.</p>}
          </CardContent>
        </Card>
        <Card className="border-neutral-800 bg-neutral-950/40">
          <CardHeader className="pb-2"><CardDescription className="text-xs uppercase tracking-wide">Subscription actions</CardDescription></CardHeader>
          <CardContent className="space-y-2">
            {subscription ? (
              <>
                <Button className="w-full" variant="outline" disabled={busy !== null || subscription.cancel_at_period_end} onClick={() => {
                  if (window.confirm("Cancel at the end of the current period? Entitlements continue until period end.")) {
                    void act("cancel", async () => { await fetchJson("/api/studio/billing/cancel", { method: "POST", body: JSON.stringify({ workspace_id: workspaceId || null }) }); setNotice("Cancellation scheduled for period end."); });
                  }
                }}>{busy === "cancel" ? "Cancelling…" : subscription.cancel_at_period_end ? "Cancellation scheduled" : "Cancel at period end"}</Button>
                <div className="flex gap-2">
                  <select className={selectClass} value={downgradePlan} onChange={(e) => setDowngradePlan(e.target.value)}>
                    <option value="">Schedule downgrade to…</option>
                    {subscriptionPlans.filter((p) => p.key !== subscription.plan_key).map((p) => <option key={p.key} value={p.key}>{p.name}</option>)}
                  </select>
                  <Button variant="outline" disabled={!downgradePlan || busy !== null} onClick={() => void act("downgrade", async () => { await fetchJson("/api/studio/billing/downgrade", { method: "POST", body: JSON.stringify({ plan_key: downgradePlan, workspace_id: workspaceId || null }) }); setNotice("Downgrade scheduled for period end."); })}>Schedule</Button>
                </div>
              </>
            ) : <p className="text-xs text-neutral-500">Actions appear once a subscription exists.</p>}
          </CardContent>
        </Card>
      </div>

      {overview?.entitlements && (
        <Card className="border-neutral-800 bg-neutral-950/40">
          <CardHeader><CardTitle className="text-sm">Plan entitlements</CardTitle><CardDescription className="text-xs">Enforced server-side. “Unlimited” is stored as a null limit in plan configuration.</CardDescription></CardHeader>
          <CardContent className="grid gap-2 sm:grid-cols-2 lg:grid-cols-4">
            {Object.entries(overview.entitlements).map(([key, value]) => (
              <div key={key} className="rounded-lg border border-neutral-800 bg-neutral-900/50 px-3 py-2">
                <p className="text-[11px] uppercase tracking-wide text-neutral-500">{entitlementLabel(key)}</p>
                <p className="mt-0.5 text-sm font-semibold text-neutral-100">{Array.isArray(value) ? (value.length ? value.join(", ") : "—") : value === null ? "Unlimited" : String(value)}</p>
              </div>
            ))}
          </CardContent>
        </Card>
      )}

      <Card className="border-neutral-800 bg-neutral-950/40">
        <CardHeader className="flex flex-row flex-wrap items-center justify-between gap-3">
          <div><CardTitle className="text-sm">Plans</CardTitle><CardDescription className="text-xs">Prices are configured by an administrator in integer minor units. Checkout activates only after server-side provider verification.</CardDescription></div>
          <div className="flex gap-1">
            {(["monthly", "annual"] as BillingInterval[]).map((value) => (
              <Button key={value} size="sm" variant={interval === value ? "default" : "outline"} onClick={() => setInterval(value)}>{value}</Button>
            ))}
          </div>
        </CardHeader>
        <CardContent className="grid gap-3 md:grid-cols-2 xl:grid-cols-3">
          {plans.length === 0 && <p className="text-sm text-neutral-400">No active plans are configured yet.</p>}
          {plans.map((plan: any) => {
            const price = priceFor(plan);
            const isCurrent = subscription?.plan_key === plan.key && plan.kind === "subscription";
            const unavailableReason = !providerReady ? "Payment provider not configured" : price === null ? "Pricing not yet configured" : null;
            return (
              <div key={plan.key} className="rounded-xl border border-neutral-800 bg-neutral-900/40 p-4">
                <p className="font-semibold text-neutral-100">{plan.name}</p>
                <p className="mt-1 text-sm text-neutral-300">{price === null ? "Pricing not yet configured" : `${money(price, plan.currency)} / ${plan.kind === "topup" ? "one-time" : interval}`}</p>
                {plan.kind === "topup" && <p className="mt-1 text-xs text-neutral-500">Adds {plan.credits_minutes} processing minutes of credits.</p>}
                <ul className="mt-2 space-y-1 text-xs text-neutral-400">{(plan.features ?? []).map((f: string) => <li key={f}>· {f}</li>)}</ul>
                <Button className="mt-3 w-full" disabled={Boolean(unavailableReason) || isCurrent || busy !== null} onClick={() => void checkout(plan.key)}>
                  {isCurrent ? "Current plan" : unavailableReason ?? (busy === `checkout:${plan.key}` ? "Opening secure checkout…" : plan.kind === "topup" ? "Buy credits" : "Subscribe")}
                </Button>
              </div>
            );
          })}
        </CardContent>
      </Card>

      <div className="grid gap-4 lg:grid-cols-2">
        <Card className="border-neutral-800 bg-neutral-950/40">
          <CardHeader><CardTitle className="text-sm">Invoices &amp; payments</CardTitle></CardHeader>
          <CardContent className="space-y-2 text-xs text-neutral-400">
            {(overview?.invoices ?? []).length === 0 && <p>No invoices recorded.</p>}
            {(overview?.invoices ?? []).map((inv: any) => (
              <div key={inv.id} className="flex justify-between rounded-lg border border-neutral-800 bg-neutral-900/50 px-3 py-2">
                <span>{inv.number} · {inv.status}</span><span>{money(inv.amount_minor, inv.currency)}</span>
              </div>
            ))}
            {(overview?.transactions ?? []).map((tx: any) => (
              <div key={tx.id} className="flex justify-between rounded-lg border border-neutral-800 bg-neutral-900/50 px-3 py-2">
                <span>{tx.plan_key ?? tx.kind} · {tx.status}</span><span>{money(tx.amount_minor, tx.currency)}</span>
              </div>
            ))}
          </CardContent>
        </Card>
        <Card className="border-neutral-800 bg-neutral-950/40">
          <CardHeader><CardTitle className="text-sm">Credit ledger</CardTitle><CardDescription className="text-xs">Balance {overview?.credits?.balance_minutes ?? 0} minutes · separate from subscription allowance</CardDescription></CardHeader>
          <CardContent className="space-y-2 text-xs text-neutral-400">
            {(overview?.credits?.transactions ?? []).length === 0 && <p>No credit transactions yet.</p>}
            {(overview?.credits?.transactions ?? []).map((tx: any) => (
              <div key={tx.id} className="flex justify-between rounded-lg border border-neutral-800 bg-neutral-900/50 px-3 py-2">
                <span>{tx.kind}{tx.expires_at ? ` · expires ${new Date(tx.expires_at).toLocaleDateString()}` : ""}</span><span>{tx.delta_minutes > 0 ? `+${tx.delta_minutes}` : tx.delta_minutes} min</span>
              </div>
            ))}
          </CardContent>
        </Card>
      </div>

      {admin && (
        <Card className="border-neutral-800 bg-neutral-950/40">
          <CardHeader><CardTitle className="flex items-center gap-2 text-sm"><CreditCard className="h-4 w-4" /> Billing administration</CardTitle>
          <CardDescription className="text-xs">Revenue counts verified succeeded transactions only, by currency (integer minor units): {Object.entries(admin.revenue_minor_by_currency ?? {}).map(([c, v]) => `${c} ${v}`).join(", ") || "none yet"}. Succeeded {admin.succeeded_transactions ?? 0} · Failed {admin.failed_transactions ?? 0}.</CardDescription></CardHeader>
          <CardContent className="grid gap-4 md:grid-cols-3 text-xs">
            <div className="space-y-2">
              <p className="font-semibold text-neutral-200">Configure plan price (minor units)</p>
              <select className={selectClass} value={cfgPlan} onChange={(e) => setCfgPlan(e.target.value)}>{plans.map((p: any) => <option key={p.key} value={p.key}>{p.name}</option>)}</select>
              <Input placeholder="Monthly minor e.g. 500000" value={cfgMonthly} onChange={(e) => setCfgMonthly(e.target.value)} />
              <Input placeholder="Annual minor e.g. 5000000" value={cfgAnnual} onChange={(e) => setCfgAnnual(e.target.value)} />
              <Input placeholder="Currency NGN" value={cfgCurrency} onChange={(e) => setCfgCurrency(e.target.value.toUpperCase())} />
              <Button size="sm" disabled={busy !== null} onClick={() => void act("cfg", async () => {
                const parse = (v: string) => v.trim() === "" ? null : Number(v.trim());
                await fetchJson("/api/studio/billing/admin", { method: "POST", body: JSON.stringify({ action: "configure_plan", plan_key: cfgPlan, price_monthly_minor: parse(cfgMonthly), price_annual_minor: parse(cfgAnnual), currency: cfgCurrency }) });
                setNotice("Plan pricing updated."); setAdmin(await fetchJson("/api/studio/billing/admin"));
              })}>Save pricing</Button>
            </div>
            <div className="space-y-2">
              <p className="font-semibold text-neutral-200">Manual grant (audited comp)</p>
              <Input placeholder="Target user UUID" value={grantUser} onChange={(e) => setGrantUser(e.target.value)} />
              <select className={selectClass} value={grantPlan} onChange={(e) => setGrantPlan(e.target.value)}>{subscriptionPlans.map((p: any) => <option key={p.key} value={p.key}>{p.name}</option>)}</select>
              <Button size="sm" disabled={busy !== null || !grantUser.trim()} onClick={() => void act("grant", async () => { await fetchJson("/api/studio/billing/admin", { method: "POST", body: JSON.stringify({ action: "manual_grant", user_id: grantUser.trim(), plan_key: grantPlan, workspace_id: workspaceId || null }) }); setNotice("Manual grant applied and audited."); })}>Apply grant</Button>
            </div>
            <div className="space-y-2">
              <p className="font-semibold text-neutral-200">Refund transaction</p>
              <Input placeholder="Payment transaction UUID" value={refundTx} onChange={(e) => setRefundTx(e.target.value)} />
              <Button size="sm" variant="outline" disabled={busy !== null || !refundTx.trim()} onClick={() => void act("refund", async () => { await fetchJson("/api/studio/billing/admin", { method: "POST", body: JSON.stringify({ action: "refund", transaction_id: refundTx.trim(), reason: "Operator refund from billing dashboard" }) }); setNotice("Refund recorded."); setAdmin(await fetchJson("/api/studio/billing/admin")); })}>Refund</Button>
              <p className="text-neutral-500">Recent audit: {(admin.audit_log ?? []).slice(0, 5).map((a: any) => a.action).join(", ") || "none"}</p>
            </div>
          </CardContent>
        </Card>
      )}
    </div>
  );
}
