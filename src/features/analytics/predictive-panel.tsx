"use client";

import { useEffect, useState } from "react";
import { FlaskConical, Loader2, Sparkles, TrendingUp } from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { buildObservationInput, buildPredictionRequest, formatRate, PREDICT_PLATFORMS } from "./analytics-adapter";

const SELECT_CLASS = "mt-1 w-full rounded-md border border-neutral-700 bg-neutral-900 p-2 text-sm text-neutral-100";
const INPUT_CLASS = "mt-1 w-full rounded-md border border-neutral-700 bg-neutral-900 p-2 text-sm text-neutral-100";

async function pFetch(path: string, init?: RequestInit): Promise<any> {
  const res = await fetch(path, { headers: { "Content-Type": "application/json" }, ...init });
  const body = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(body.message || body.error || `Request failed (HTTP ${res.status}).`);
  return body;
}

function numOrNull(v: string): number | null {
  const t = v.trim();
  if (!t) return null;
  const n = Number(t);
  return Number.isFinite(n) ? n : null;
}

export function PredictivePanel() {
  const [busy, setBusy] = useState<string | null>(null);
  const [message, setMessage] = useState<string | null>(null);
  const [messageIsError, setMessageIsError] = useState(false);

  const [storedCount, setStoredCount] = useState<number | null>(null);
  const [syncNote, setSyncNote] = useState<string | null>(null);

  const [predPlatform, setPredPlatform] = useState("youtube");
  const [predDuration, setPredDuration] = useState("");
  const [predTopics, setPredTopics] = useState("");
  const [predHour, setPredHour] = useState("");
  const [predViews, setPredViews] = useState("");
  const [prediction, setPrediction] = useState<any>(null);

  const [insights, setInsights] = useState<any>(null);
  const [review, setReview] = useState<any>(null);

  const [expName, setExpName] = useState("");
  const [expHypothesis, setExpHypothesis] = useState("");
  const [expMetric, setExpMetric] = useState("engagement_rate");
  const [expPlatform, setExpPlatform] = useState("youtube");
  const [expVariantA, setExpVariantA] = useState("A");
  const [expVariantB, setExpVariantB] = useState("B");
  const [expMinSample, setExpMinSample] = useState("30");
  const [experiment, setExperiment] = useState<any>(null);
  const [expIdInput, setExpIdInput] = useState("");
  const [obsVariant, setObsVariant] = useState("A");
  const [obsValue, setObsValue] = useState("");
  const [obsId, setObsId] = useState("");
  const [evaluation, setEvaluation] = useState<any>(null);

  const [profiles, setProfiles] = useState<any[]>([]);
  const [activeVersion, setActiveVersion] = useState<number | null>(null);

  async function act(key: string, fn: () => Promise<string>) {
    setBusy(key);
    try {
      const text = await fn();
      if (text) { setMessage(text); setMessageIsError(false); }
    } catch (e) {
      setMessage(e instanceof Error ? e.message : "Request failed."); setMessageIsError(true);
    } finally { setBusy(null); }
  }

  async function refreshCounts() {
    try {
      const list = await pFetch("/api/studio/agent/analytics?limit=1");
      setStoredCount(typeof list.total === "number" ? list.total : null);
      const prof = await pFetch("/api/studio/agent/analytics/profiles");
      setProfiles(Array.isArray(prof.profiles) ? prof.profiles : []);
      setActiveVersion(typeof prof.active_version === "number" ? prof.active_version : null);
    } catch { /* panel sections surface their own errors on use */ }
  }

  useEffect(() => { void refreshCounts(); }, []);

  async function syncAnalytics() {
    await act("sync", async () => {
      const result = await pFetch("/api/studio/agent/analytics", { method: "POST", body: JSON.stringify({}) });
      setStoredCount(typeof result.total_stored === "number" ? result.total_stored : null);
      setSyncNote(result.note ?? null);
      const rejected = Array.isArray(result.rejected) ? result.rejected.length : 0;
      return `Synced ${result.accepted ?? 0} record(s) from ${result.synced_posts ?? 0} post(s)` +
        `${rejected ? `; ${rejected} rejected (see backend validation)` : ""}` +
        `${result.note ? `. ${result.note}` : ""}.`;
    });
  }

  async function runPrediction() {
    await act("predict", async () => {
      const features = buildPredictionRequest({
        platform: predPlatform,
        durationSeconds: numOrNull(predDuration),
        topicsText: predTopics,
        publishHourLocal: numOrNull(predHour),
        expectedViews: numOrNull(predViews),
      });
      const result = await pFetch("/api/studio/agent/analytics/predict", {
        method: "POST", body: JSON.stringify(features),
      });
      setPrediction(result);
      return result.status === "ok"
        ? `Prediction ready for ${predPlatform} (confidence: ${result.confidence}).`
        : "Not enough verified history for this platform yet — see the insufficient-data notice below.";
    });
  }

  async function loadInsights() {
    await act("insights", async () => {
      const result = await pFetch("/api/studio/agent/analytics/insights", { method: "POST", body: JSON.stringify({}) });
      setInsights(result);
      return `Intelligence updated from ${result.totals?.usable_records ?? 0} usable record(s).`;
    });
  }

  async function loadReview() {
    await act("review", async () => {
      const result = await pFetch("/api/studio/agent/analytics/review", { method: "POST", body: JSON.stringify({}) });
      setReview(result);
      return "Agent optimization report generated (facts, predictions, and recommendations kept separate).";
    });
  }

  async function createExperiment() {
    await act("exp-create", async () => {
      const created = await pFetch("/api/studio/agent/analytics/experiments", {
        method: "POST",
        body: JSON.stringify({
          name: expName, hypothesis: expHypothesis, metric: expMetric, platform: expPlatform,
          variants: [expVariantA.trim(), expVariantB.trim()],
          min_sample_per_variant: Number(expMinSample),
        }),
      });
      setExperiment(created);
      setExpIdInput(created.experiment_id);
      setObsVariant(created.variants?.[0] ?? "A");
      setEvaluation(null);
      return `Experiment "${created.name}" created. Record observations per variant as measured values become available.`;
    });
  }

  async function loadExperiment() {
    await act("exp-load", async () => {
      const loaded = await pFetch(`/api/studio/agent/analytics/experiments/${expIdInput.trim()}`);
      setExperiment(loaded);
      setObsVariant(loaded.variants?.[0] ?? "A");
      return `Loaded experiment "${loaded.name}" (${Object.keys(loaded.observations ?? {}).length} observations).`;
    });
  }

  async function addObservation() {
    if (!experiment) throw new Error("Create or load an experiment first.");
    await act("exp-obs", async () => {
      const obs = buildObservationInput({ variant: obsVariant, value: Number(obsValue), observationId: obsId || undefined });
      const result = await pFetch(`/api/studio/agent/analytics/experiments/${experiment.experiment_id}/action`, {
        method: "POST",
        body: JSON.stringify({ action: "observe", ...obs }),
      });
      setObsValue("");
      return result.deduplicated
        ? "Observation already recorded (deduplicated by observation ID)."
        : "Observation recorded as a manual measurement.";
    });
  }

  async function evaluateExperiment() {
    if (!experiment) throw new Error("Create or load an experiment first.");
    await act("exp-eval", async () => {
      const result = await pFetch(`/api/studio/agent/analytics/experiments/${experiment.experiment_id}/action`, {
        method: "POST", body: JSON.stringify({ action: "evaluate" }),
      });
      setEvaluation(result);
      return result.status === "inconclusive_insufficient_sample"
        ? "Inconclusive: below the minimum comparable sample per variant. No winner declared."
        : `Evaluation: ${result.status}${result.winner ? ` — variant ${result.winner} leads` : ""}.`;
    });
  }

  async function profileAction(action: "propose" | "apply" | "rollback", version?: number) {
    await act(`profile-${action}`, async () => {
      const result = await pFetch("/api/studio/agent/analytics/profiles", {
        method: "POST",
        body: JSON.stringify(version ? { action, version } : { action }),
      });
      await refreshCounts();
      if (action === "propose") return `Draft optimization profile v${result.version} proposed from current evidence. It has no effect until you apply it.`;
      if (action === "apply") return `Optimization profile v${result.version} is now active. Only agent workflows that explicitly enable it will use it.`;
      return `Rolled back to profile v${result.version}.`;
    });
  }

  const obsCount = experiment ? Object.keys(experiment.observations ?? {}).length : 0;

  return (
    <div className="space-y-6">
      <header className="space-y-1 px-1">
        <h2 className="flex items-center gap-2 font-mono text-lg font-black uppercase tracking-tight text-neutral-100">
          <TrendingUp className="h-5 w-5" aria-hidden /> Predictive Analytics
        </h2>
        <p className="max-w-3xl text-xs font-medium text-neutral-400">
          Baseline estimates from your verified provider records only. Predictions need enough mature
          history per platform; below that threshold ClipForge says so instead of inventing numbers.
          Predictions are estimates, never guarantees, and are kept separate from measured results.
        </p>
      </header>

      {message && (
        <div role={messageIsError ? "alert" : "status"} className={`rounded-md border p-3 text-sm ${messageIsError ? "border-red-500/40 bg-red-500/10 text-red-200" : "border-emerald-500/40 bg-emerald-500/10 text-emerald-200"}`}>
          {message}
        </div>
      )}

      <Card>
        <CardHeader>
          <CardTitle>Sync verified performance records</CardTitle>
          <CardDescription>
            Copies latest provider snapshots from published posts into the predictive layer (idempotent —
            re-syncing never duplicates). Metrics a provider does not return stay unavailable, not zero.
            {storedCount !== null ? ` Currently stored: ${storedCount} record(s).` : ""}
            {syncNote ? ` ${syncNote}` : ""}
          </CardDescription>
        </CardHeader>
        <CardContent>
          <Button type="button" onClick={syncAnalytics} disabled={busy === "sync"}>
            {busy === "sync" ? <Loader2 className="mr-2 h-4 w-4 animate-spin" aria-hidden /> : null}
            Sync provider analytics
          </Button>
        </CardContent>
      </Card>

      <div className="grid gap-6 xl:grid-cols-2">
        <Card>
          <CardHeader>
            <CardTitle>Predict content performance</CardTitle>
            <CardDescription>Baseline per-platform estimate from synced history. Topic/duration/hour subsets are used only when they meet the minimum sample.</CardDescription>
          </CardHeader>
          <CardContent className="space-y-4">
            <div className="grid gap-4 sm:grid-cols-2">
              <label htmlFor="pred-platform" className="text-sm text-neutral-300">Platform
                <select id="pred-platform" className={SELECT_CLASS} value={predPlatform} onChange={(e) => setPredPlatform(e.target.value)}>
                  {PREDICT_PLATFORMS.map((p) => <option key={p} value={p}>{p}</option>)}
                </select>
              </label>
              <label htmlFor="pred-duration" className="text-sm text-neutral-300">Clip duration (seconds, optional)
                <input id="pred-duration" type="number" min={0} className={INPUT_CLASS} value={predDuration} onChange={(e) => setPredDuration(e.target.value)} placeholder="e.g. 35" />
              </label>
              <label htmlFor="pred-topics" className="text-sm text-neutral-300">Topics (comma separated, optional)
                <input id="pred-topics" className={INPUT_CLASS} value={predTopics} onChange={(e) => setPredTopics(e.target.value)} placeholder="e.g. pricing, founder stories" />
              </label>
              <label htmlFor="pred-hour" className="text-sm text-neutral-300">Planned publish hour local (0–23, optional)
                <input id="pred-hour" type="number" min={0} max={23} className={INPUT_CLASS} value={predHour} onChange={(e) => setPredHour(e.target.value)} />
              </label>
              <label htmlFor="pred-views" className="text-sm text-neutral-300">Expected views (optional, for engagement range)
                <input id="pred-views" type="number" min={0} className={INPUT_CLASS} value={predViews} onChange={(e) => setPredViews(e.target.value)} />
              </label>
            </div>
            <Button type="button" onClick={runPrediction} disabled={busy === "predict"}>
              {busy === "predict" ? <Loader2 className="mr-2 h-4 w-4 animate-spin" aria-hidden /> : <Sparkles className="mr-2 h-4 w-4" aria-hidden />}
              Estimate performance
            </Button>
            {prediction && (
              <div className="space-y-2 rounded-md border border-neutral-800 p-3 text-sm">
                {prediction.status === "ok" ? (
                  <>
                    <div className="flex flex-wrap gap-2">
                      <Badge variant="secondary">confidence: {prediction.confidence}</Badge>
                      <Badge variant="outline">subset: {prediction.prediction?.subset}</Badge>
                      <Badge variant="outline">n={prediction.prediction?.sample_size}</Badge>
                    </div>
                    <p className="text-neutral-200">
                      Expected engagement rate (middle range): median <strong>{formatRate(prediction.prediction?.engagement_rate_median)}</strong>
                      {" "}(p25 {formatRate(prediction.prediction?.engagement_rate_p25)} – p75 {formatRate(prediction.prediction?.engagement_rate_p75)})
                      {prediction.prediction?.engagement_basis?.length ? `, basis: ${prediction.prediction.engagement_basis.join(", ")}` : ""}.
                    </p>
                    {prediction.prediction?.completion_rate_p25 !== undefined && (
                      <p className="text-xs text-neutral-400">Observed completion rate range in this evidence pool: {formatRate(prediction.prediction.completion_rate_p25)} – {formatRate(prediction.prediction.completion_rate_p75)}.</p>
                    )}
                    {prediction.prediction?.expected_engagements_from_expected_views && (
                      <p className="text-xs text-neutral-400">
                        At your expected views: roughly {Math.round(prediction.prediction.expected_engagements_from_expected_views.p25)}–{Math.round(prediction.prediction.expected_engagements_from_expected_views.p75)} engagements (median {Math.round(prediction.prediction.expected_engagements_from_expected_views.median)}). Arithmetic on your number, not a view forecast.
                      </p>
                    )}
                  </>
                ) : (
                  <p className="text-amber-200">Insufficient verified history for {prediction.platform}: {prediction.measured?.usable_records ?? 0} usable record(s), minimum {prediction.minimum_samples} required. Sync more published posts; no estimate is shown meanwhile.</p>
                )}
                <ul className="list-disc space-y-1 pl-4 text-xs text-neutral-400">
                  {(prediction.explanations ?? []).map((t: string, i: number) => <li key={i}>{t}</li>)}
                  {(prediction.missing_data ?? []).map((t: string, i: number) => <li key={`m-${i}`}>Missing: {t}</li>)}
                </ul>
                {prediction.disclaimer && <p className="text-[11px] text-neutral-500">{prediction.disclaimer}</p>}
              </div>
            )}
          </CardContent>
        </Card>

        <Card>
          <CardHeader>
            <CardTitle>Audience &amp; content intelligence</CardTitle>
            <CardDescription>Patterns from synced records only. Groups below the reporting threshold are listed as limitations, not conclusions.</CardDescription>
          </CardHeader>
          <CardContent className="space-y-4">
            <div className="flex flex-wrap gap-2">
              <Button type="button" onClick={loadInsights} disabled={busy === "insights"}>
                {busy === "insights" ? <Loader2 className="mr-2 h-4 w-4 animate-spin" aria-hidden /> : null}Load insights
              </Button>
              <Button type="button" variant="secondary" onClick={loadReview} disabled={busy === "review"}>
                {busy === "review" ? <Loader2 className="mr-2 h-4 w-4 animate-spin" aria-hidden /> : null}Agent optimization report
              </Button>
            </div>
            {insights && (
              <div className="space-y-3 text-sm">
                <p className="text-xs text-neutral-400">
                  {insights.totals?.usable_records ?? 0} usable of {insights.totals?.records_stored ?? 0} stored records.
                  {insights.publishing?.frequency?.posts_per_week != null
                    ? ` Measured cadence ≈ ${insights.publishing.frequency.posts_per_week}/week over ${insights.publishing.frequency.span_days} days.`
                    : ""}
                  {insights.publishing?.best_windows_local?.length
                    ? ` Strongest observed publish hours (local): ${insights.publishing.best_windows_local.map((w: any) => `${w.hour_local}:00 (n=${w.n})`).join(", ")}.`
                    : ""}
                </p>
                {(insights.findings ?? []).map((f: any, i: number) => (
                  <p key={i} className="rounded-md border border-neutral-800 p-2 text-xs text-neutral-300">
                    <Badge variant="secondary" className="mr-2">{f.kind}</Badge>{f.detail} <span className="text-neutral-500">(evidence n={f.evidence_n})</span>
                  </p>
                ))}
                {(insights.limitations ?? []).map((t: string, i: number) => (
                  <p key={`l-${i}`} className="text-xs text-neutral-500">Limitation: {t}</p>
                ))}
                <p className="text-[11px] text-neutral-500">{insights.note}</p>
              </div>
            )}
            {review && (
              <div className="space-y-2 text-sm">
                <p className="text-xs font-medium text-neutral-300">Agent report — recommendations (separate from measured facts above)</p>
                {(review.recommendations ?? []).map((r: any, i: number) => (
                  <p key={i} className="rounded-md border border-neutral-800 p-2 text-xs text-neutral-300">
                    <Badge variant="outline" className="mr-2">{r.kind}</Badge>{r.recommendation} <span className="text-neutral-500">Basis: {r.basis}</span>
                  </p>
                ))}
                {(review.recommendations ?? []).length === 0 && <p className="text-xs text-neutral-500">No recommendations yet — more synced history is needed.</p>}
                {review.proposed_optimization_profile && (
                  <p className="text-xs text-neutral-500">Profile proposal: {review.proposed_optimization_profile.status}
                    {review.proposed_optimization_profile.version ? ` v${review.proposed_optimization_profile.version}` : ""} — {review.proposed_optimization_profile.note}</p>
                )}
              </div>
            )}
            {!insights && !review && <p className="text-sm text-neutral-400">Nothing loaded yet. Sync first, then load insights.</p>}
          </CardContent>
        </Card>
      </div>

      <Card>
        <CardHeader>
          <CardTitle className="flex items-center gap-2"><FlaskConical className="h-4 w-4" aria-hidden /> Controlled experiments (A/B)</CardTitle>
          <CardDescription>
            Define a hypothesis and a primary metric, record measured values per variant, then evaluate.
            Significance is only reported past your minimum sample with a proper two-sample test;
            otherwise the result is explicitly inconclusive. Observations here are labelled manual
            measurements — record the provider-measured value you are testing.
          </CardDescription>
        </CardHeader>
        <CardContent className="space-y-4">
          <div className="grid gap-4 md:grid-cols-2">
            <label htmlFor="exp-name" className="text-sm text-neutral-300">Experiment name
              <input id="exp-name" className={INPUT_CLASS} value={expName} onChange={(e) => setExpName(e.target.value)} placeholder="e.g. Bold hook vs question hook" />
            </label>
            <label htmlFor="exp-hyp" className="text-sm text-neutral-300">Hypothesis
              <input id="exp-hyp" className={INPUT_CLASS} value={expHypothesis} onChange={(e) => setExpHypothesis(e.target.value)} placeholder="Variant B lifts engagement rate" />
            </label>
            <label htmlFor="exp-metric" className="text-sm text-neutral-300">Primary metric
              <select id="exp-metric" className={SELECT_CLASS} value={expMetric} onChange={(e) => setExpMetric(e.target.value)}>
                <option value="engagement_rate">engagement_rate (derived)</option>
                {["views", "impressions", "watch_time_seconds", "avg_view_duration_seconds", "retention_rate", "completion_rate", "likes", "comments", "shares", "saves", "audience_size", "follower_growth", "ctr"].map((m) => (
                  <option key={m} value={m}>{m}</option>
                ))}
              </select>
            </label>
            <label htmlFor="exp-platform" className="text-sm text-neutral-300">Platform
              <select id="exp-platform" className={SELECT_CLASS} value={expPlatform} onChange={(e) => setExpPlatform(e.target.value)}>
                {PREDICT_PLATFORMS.map((p) => <option key={p} value={p}>{p}</option>)}
              </select>
            </label>
            <label htmlFor="exp-va" className="text-sm text-neutral-300">Variant A label
              <input id="exp-va" className={INPUT_CLASS} value={expVariantA} onChange={(e) => setExpVariantA(e.target.value)} />
            </label>
            <label htmlFor="exp-vb" className="text-sm text-neutral-300">Variant B label
              <input id="exp-vb" className={INPUT_CLASS} value={expVariantB} onChange={(e) => setExpVariantB(e.target.value)} />
            </label>
            <label htmlFor="exp-min" className="text-sm text-neutral-300">Minimum sample per variant
              <input id="exp-min" type="number" min={5} max={10000} className={INPUT_CLASS} value={expMinSample} onChange={(e) => setExpMinSample(e.target.value)} />
            </label>
          </div>
          <Button type="button" onClick={createExperiment} disabled={busy === "exp-create"}>
            {busy === "exp-create" ? <Loader2 className="mr-2 h-4 w-4 animate-spin" aria-hidden /> : null}Create experiment
          </Button>

          <div className="flex flex-wrap items-end gap-3">
            <label htmlFor="exp-id" className="min-w-64 flex-1 text-sm text-neutral-300">Existing experiment ID
              <input id="exp-id" className={INPUT_CLASS} value={expIdInput} onChange={(e) => setExpIdInput(e.target.value)} placeholder="32-hex experiment id" />
            </label>
            <Button type="button" variant="outline" onClick={loadExperiment} disabled={busy === "exp-load" || !expIdInput.trim()}>
              {busy === "exp-load" ? <Loader2 className="mr-2 h-4 w-4 animate-spin" aria-hidden /> : null}Load
            </Button>
          </div>

          {experiment && (
            <div className="space-y-3 rounded-md border border-neutral-800 p-3 text-sm">
              <div className="flex flex-wrap gap-2">
                <Badge variant="secondary">{experiment.status}</Badge>
                <Badge variant="outline">{experiment.platform} · {experiment.metric}</Badge>
                <Badge variant="outline">{obsCount} observations</Badge>
              </div>
              <p className="text-xs text-neutral-400">{experiment.hypothesis} (min {experiment.min_sample_per_variant}/variant)</p>
              <div className="flex flex-wrap items-end gap-3">
                <label htmlFor="obs-variant" className="text-sm text-neutral-300">Variant
                  <select id="obs-variant" className={SELECT_CLASS} value={obsVariant} onChange={(e) => setObsVariant(e.target.value)}>
                    {(experiment.variants ?? ["A", "B"]).map((v: string) => <option key={v} value={v}>{v}</option>)}
                  </select>
                </label>
                <label htmlFor="obs-value" className="text-sm text-neutral-300">Measured value
                  <input id="obs-value" type="number" step="any" className={INPUT_CLASS} value={obsValue} onChange={(e) => setObsValue(e.target.value)} />
                </label>
                <label htmlFor="obs-id" className="text-sm text-neutral-300">Observation ID (optional, for dedupe)
                  <input id="obs-id" className={INPUT_CLASS} value={obsId} onChange={(e) => setObsId(e.target.value)} placeholder="e.g. post-123456" />
                </label>
                <Button type="button" size="sm" onClick={addObservation} disabled={busy === "exp-obs" || obsValue.trim() === ""}>
                  {busy === "exp-obs" ? <Loader2 className="mr-1 h-4 w-4 animate-spin" aria-hidden /> : null}Record observation
                </Button>
                <Button type="button" size="sm" variant="secondary" onClick={evaluateExperiment} disabled={busy === "exp-eval"}>
                  {busy === "exp-eval" ? <Loader2 className="mr-1 h-4 w-4 animate-spin" aria-hidden /> : null}Evaluate
                </Button>
              </div>
              {evaluation && (
                <div className="space-y-1 text-xs text-neutral-300">
                  <p>
                    <Badge variant={evaluation.significant ? "secondary" : "outline"}>{evaluation.status}</Badge>
                    {" counts: "}{Object.entries(evaluation.counts ?? {}).map(([k, v]) => `${k}=${v}`).join(", ")}
                    {` (minimum ${evaluation.min_sample_per_variant}/variant)`}
                    {evaluation.winner ? ` · leading variant: ${evaluation.winner}` : ""}
                    {typeof evaluation.p_value === "number" ? ` · p=${evaluation.p_value.toExponential(2)}` : ""}
                    {typeof evaluation.effect_b_minus_a === "number" ? ` · effect B−A ${evaluation.effect_b_minus_a.toFixed(4)} ${evaluation.metric}` : ""}
                  </p>
                  <p className="text-neutral-400">{evaluation.recommendation} Method: {evaluation.method}.</p>
                  {(evaluation.excluded_platform_mismatch > 0 || evaluation.excluded_window_mismatch > 0) && (
                    <p className="text-neutral-500">Excluded {evaluation.excluded_platform_mismatch} platform-mismatched and {evaluation.excluded_window_mismatch} window-mismatched observations — incompatible audiences are never pooled.</p>
                  )}
                </div>
              )}
            </div>
          )}
        </CardContent>
      </Card>

      <Card>
        <CardHeader>
          <CardTitle>Optimization profiles (feedback loop)</CardTitle>
          <CardDescription>
            Evidence-backed adjustments (topic boosts, preferred durations, best hours) proposed from your
            synced records. A proposal is a draft with no effect. Applying is your explicit approval;
            it only influences Content Agent workflows that enable “use optimization profile”, in bounded,
            recorded ways, and can be rolled back at any time. Scoring weights are never changed automatically.
          </CardDescription>
        </CardHeader>
        <CardContent className="space-y-3">
          <div className="flex flex-wrap gap-2">
            <Button type="button" onClick={() => profileAction("propose")} disabled={busy === "profile-propose"}>
              {busy === "profile-propose" ? <Loader2 className="mr-2 h-4 w-4 animate-spin" aria-hidden /> : null}Propose profile from evidence
            </Button>
            <Button type="button" variant="outline" onClick={() => profileAction("rollback")} disabled={busy === "profile-rollback" || activeVersion === null}>
              {busy === "profile-rollback" ? <Loader2 className="mr-2 h-4 w-4 animate-spin" aria-hidden /> : null}Roll back active profile
            </Button>
          </div>
          {profiles.length === 0 && <p className="text-sm text-neutral-400">No profiles yet. Sync analytics, then propose one — proposals need sufficient verified records.</p>}
          {profiles.map((p: any) => (
            <div key={p.version} className="flex flex-wrap items-center justify-between gap-2 rounded-md border border-neutral-800 p-3 text-sm">
              <div>
                <Badge variant={p.status === "active" ? "secondary" : "outline"}>v{p.version} · {p.status}</Badge>
                <span className="ml-2 text-xs text-neutral-400">
                  topics: {Object.entries(p.adjustments?.topic_boosts ?? {}).map(([t, b]) => `${t} +${b}`).join(", ") || "none"}
                  {" · "}durations: {(p.adjustments?.preferred_duration_buckets ?? []).join(", ") || "none"}
                  {" · "}best hours: {(p.adjustments?.best_hours_local ?? []).join(", ") || "none"}
                  {" · "}evidence n={p.evidence?.usable_records ?? 0}
                </span>
              </div>
              {p.status === "draft" && (
                <Button type="button" size="sm" onClick={() => profileAction("apply", p.version)} disabled={busy === "profile-apply"}>
                  {busy === "profile-apply" ? <Loader2 className="mr-1 h-4 w-4 animate-spin" aria-hidden /> : null}Apply v{p.version}
                </Button>
              )}
            </div>
          ))}
        </CardContent>
      </Card>
    </div>
  );
}
