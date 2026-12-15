"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import Link from "next/link";
import { createBrowserClient } from "@supabase/ssr";
import { Bot, CalendarClock, Loader2, Play, Pause, RotateCcw, Square, RefreshCw, Sparkles, Trash2, XCircle } from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { EDITING_PRESETS } from "@/features/editor/editing-presets";
import { EXPORT_PRESETS } from "@/features/editor/export-presets";
import {
  AGENT_APPROVAL_POLICIES,
  AGENT_ASPECTS,
  AGENT_AUDIENCES,
  AGENT_PUBLISH_PROVIDERS,
  AGENT_TONES,
  buildAgentWorkflowCreate,
  buildPublishingQueueBody,
  type AgentMemoryView,
  type AgentStrategyView,
  type AgentWorkflowView,
} from "./agent-config";
import { LOCALIZATION_LANGUAGES, UNAVAILABLE_LOCALIZATION, type LocalizationCapabilities } from "@/lib/localization/policy";

type CompletedJob = {
  id: string;
  project_id: string;
  worker_node_id: string | null;
  created_at: string;
  projects: { title: string } | { title: string }[] | null;
};

type AgentTemplate = { id: string; label: string; config: Record<string, unknown> };

const SELECT_CLASS = "mt-1 w-full rounded-md border border-neutral-700 bg-neutral-900 p-2 text-sm text-neutral-100";
const INPUT_CLASS = "mt-1 w-full rounded-md border border-neutral-700 bg-neutral-900 p-2 text-sm text-neutral-100";

async function agentFetch(path: string, init?: RequestInit): Promise<any> {
  const res = await fetch(path, { headers: { "Content-Type": "application/json" }, ...init });
  const body = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(body.message || body.error || `Request failed (HTTP ${res.status}).`);
  return body;
}

function projectTitle(job: CompletedJob): string {
  const p = Array.isArray(job.projects) ? job.projects[0] : job.projects;
  return p?.title ?? "Untitled project";
}

interface CreateForm {
  name: string;
  jobId: string;
  prompt: string;
  targetCount: string;
  approvalPolicy: string;
  editingPreset: string;
  exportPreset: string;
  aspectRatio: string;
  audience: string;
  tone: string;
  publishProvider: string;
  publishPresetId: string;
  publishScheduledAtLocal: string;
  publishTimezone: string;
  publishAuthorized: boolean;
  generateMetadata: boolean;
  render: boolean;
  budgetMetadata: string;
  budgetRenders: string;
  transcriptionLanguage: string;
  targetLanguages: string[];
  dubbing: boolean;
}

const INITIAL_FORM: CreateForm = {
  name: "",
  jobId: "",
  prompt: "",
  targetCount: "3",
  approvalPolicy: "manual",
  editingPreset: "",
  exportPreset: "",
  aspectRatio: "9:16",
  audience: "",
  tone: "",
  publishProvider: "",
  publishPresetId: "",
  publishScheduledAtLocal: "",
  publishTimezone: "",
  publishAuthorized: false,
  generateMetadata: true,
  render: true,
  budgetMetadata: "",
  budgetRenders: "",
  transcriptionLanguage: "",
  targetLanguages: [],
  dubbing: false,
};

export function AgentWorkspace() {
  const supabase = useMemo(() => createBrowserClient(
    process.env.NEXT_PUBLIC_SUPABASE_URL!,
    process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY!,
  ), []);

  const [jobs, setJobs] = useState<CompletedJob[]>([]);
  const [jobsError, setJobsError] = useState<string | null>(null);
  const [workflows, setWorkflows] = useState<AgentWorkflowView[]>([]);
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [templates, setTemplates] = useState<AgentTemplate[]>([]);
  const [memory, setMemory] = useState<AgentMemoryView | null>(null);
  const [strategy, setStrategy] = useState<AgentStrategyView | null>(null);
  const [strategyJobId, setStrategyJobId] = useState("");

  const [form, setForm] = useState<CreateForm>(INITIAL_FORM);
  const [locCaps, setLocCaps] = useState<LocalizationCapabilities>(UNAVAILABLE_LOCALIZATION);
  useEffect(() => {
    let cancelled = false;
    (async () => {
      try {
        const res = await fetch("/api/studio/localization/capabilities", { cache: "no-store" });
        if (!res.ok) return;
        const body = await res.json().catch(() => null);
        if (!cancelled && body && typeof body === "object") setLocCaps(body as LocalizationCapabilities);
      } catch { /* localization controls stay disabled with reasons */ }
    })();
    return () => { cancelled = true; };
  }, []);
  const ttsAvailable = locCaps.tts.status === "available";
  const [memForm, setMemForm] = useState<Record<string, string>>({});
  const [approvalChecks, setApprovalChecks] = useState<Record<string, boolean>>({});
  const [queued, setQueued] = useState<Record<string, string>>({});

  const [busy, setBusy] = useState<string | null>(null);
  const [message, setMessage] = useState<string | null>(null);
  const [messageIsError, setMessageIsError] = useState(false);
  const [loading, setLoading] = useState(true);

  const selected = workflows.find((w) => w.workflow_id === selectedId) ?? null;
  const selectedRef = useRef(selected);
  selectedRef.current = selected;

  const usableJobs = useMemo(() => jobs.filter((j) => Boolean(j.worker_node_id)), [jobs]);
  const policyDescription = useMemo(
    () => AGENT_APPROVAL_POLICIES.find((p) => p.id === form.approvalPolicy)?.description ?? "",
    [form.approvalPolicy],
  );

  const setMessageScoped = useCallback((text: string, isError = false) => {
    setMessage(text);
    setMessageIsError(isError);
  }, []);

  const refreshSelected = useCallback(async () => {
    const id = selectedRef.current?.workflow_id;
    if (!id) return;
    const fresh = await agentFetch(`/api/studio/agent/workflows/${id}`);
    setWorkflows((prev) => prev.map((w) => (w.workflow_id === id ? fresh : w)));
  }, []);

  /* Initial load ---------------------------------------------------- */
  useEffect(() => {
    let cancelled = false;
    (async () => {
      setLoading(true);
      try {
        const { data: { user }, error: authError } = await supabase.auth.getUser();
        if (authError || !user) throw new Error("Your session has expired. Sign in again.");
        const { data, error: jobsError } = await supabase
          .from("jobs")
          .select("id, project_id, worker_node_id, created_at, projects!inner(title, user_id)")
          .eq("projects.user_id", user.id)
          .eq("status", "completed")
          .order("created_at", { ascending: false })
          .limit(50);
        if (cancelled) return;
        if (jobsError) { setJobsError("Could not load completed jobs."); }
        else {
          const rows = (data ?? []) as unknown as CompletedJob[];
          setJobs(rows);
          const firstUsable = rows.find((j) => j.worker_node_id);
          setForm((prev) => (prev.jobId ? prev : { ...prev, jobId: firstUsable?.id ?? "" }));
          setStrategyJobId(firstUsable?.id ?? "");
        }
        const [wfBody, memBody, tplBody] = await Promise.allSettled([
          agentFetch("/api/studio/agent/workflows"),
          agentFetch("/api/studio/agent/memory"),
          agentFetch("/api/studio/agent/templates"),
        ]);
        if (cancelled) return;
        if (wfBody.status === "fulfilled") {
          const list = (wfBody.value.workflows ?? []) as AgentWorkflowView[];
          setWorkflows(list);
          setSelectedId(list[0]?.workflow_id ?? null);
        } else {
          setMessageScoped(wfBody.reason instanceof Error ? wfBody.reason.message : "Could not load workflows.", true);
        }
        if (memBody.status === "fulfilled") {
          const mem = memBody.value as AgentMemoryView;
          setMemory(mem);
          const prefs = mem.preferences ?? {};
          const asString = (v: unknown) => (typeof v === "string" ? v : v === undefined || v === null ? "" : String(v));
          setMemForm({
            editing_preset: asString(prefs.editing_preset),
            aspect_ratio: asString(prefs.aspect_ratio),
            audience: asString(prefs.audience),
            tone: asString(prefs.tone),
            approval_policy: asString(prefs.approval_policy),
            target_count: prefs.target_count === undefined ? "" : String(prefs.target_count),
            publish_provider: asString(prefs.publish_provider),
            content_goals: asString(prefs.content_goals),
            preferred_topics: asString(prefs.preferred_topics),
          });
          setForm((prev) => ({
            ...prev,
            editingPreset: prev.editingPreset || asString(prefs.editing_preset),
            audience: prev.audience || asString(prefs.audience),
            tone: prev.tone || asString(prefs.tone),
            approvalPolicy: prev.approvalPolicy !== INITIAL_FORM.approvalPolicy ? prev.approvalPolicy : (asString(prefs.approval_policy) || prev.approvalPolicy),
            targetCount: prev.targetCount !== INITIAL_FORM.targetCount ? prev.targetCount : (prefs.target_count === undefined ? prev.targetCount : String(prefs.target_count)),
            aspectRatio: prev.aspectRatio !== INITIAL_FORM.aspectRatio ? prev.aspectRatio : (asString(prefs.aspect_ratio) || prev.aspectRatio),
            publishProvider: prev.publishProvider || asString(prefs.publish_provider),
          }));
        }
        if (tplBody.status === "fulfilled") setTemplates((tplBody.value.templates ?? []) as AgentTemplate[]);
      } catch (e) {
        if (!cancelled) setMessageScoped(e instanceof Error ? e.message : "Could not load the agent workspace.", true);
      } finally {
        if (!cancelled) setLoading(false);
      }
    })();
    return () => { cancelled = true; };
  }, [supabase, setMessageScoped]);

  /* Poll while running ---------------------------------------------- */
  const selectedState = selected?.state;
  const selectedWorkflowId = selected?.workflow_id;
  useEffect(() => {
    if (selectedState !== "RUNNING" || !selectedWorkflowId) return undefined;
    const id = selectedWorkflowId;
    const timer = window.setInterval(() => {
      agentFetch(`/api/studio/agent/workflows/${id}`)
        .then((fresh) => setWorkflows((prev) => prev.map((w) => (w.workflow_id === id ? fresh : w))))
        .catch(() => undefined);
    }, 3000);
    return () => window.clearInterval(timer);
  }, [selectedWorkflowId, selectedState]);

  /* Reset approval checkboxes when entering a gate ------------------- */
  const selectedStage = selected?.stage;
  useEffect(() => {
    if (selectedState === "APPROVAL_PENDING" && selected) {
      const init: Record<string, boolean> = {};
      for (const clip of selected.clips) init[clip.filename] = clip.status !== "rejected";
      setApprovalChecks(init);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [selectedWorkflowId, selectedState, selectedStage]);

  async function act(key: string, fn: () => Promise<string>) {
    setBusy(key);
    try {
      const text = await fn();
      if (text) setMessageScoped(text);
    } catch (e) {
      setMessageScoped(e instanceof Error ? e.message : "Action failed.", true);
    } finally {
      setBusy(null);
    }
  }

  function applyTemplate(templateId: string) {
    const tpl = templates.find((t) => t.id === templateId);
    if (!tpl) return;
    setForm((prev) => {
      const next = { ...prev };
      if (typeof tpl.config.approval_policy === "string") next.approvalPolicy = tpl.config.approval_policy;
      if (typeof tpl.config.generate_metadata === "boolean") next.generateMetadata = tpl.config.generate_metadata;
      if (typeof tpl.config.render === "boolean") next.render = tpl.config.render;
      if (typeof tpl.config.transcription_language === "string") next.transcriptionLanguage = tpl.config.transcription_language;
      if (Array.isArray(tpl.config.target_languages)) next.targetLanguages = tpl.config.target_languages.filter((v): v is string => typeof v === "string").slice(0, 3);
      if (typeof tpl.config.dubbing === "boolean") next.dubbing = tpl.config.dubbing;
      return next;
    });
    setMessageScoped(`Template "${tpl.label}" applied to the form. Adjust the source job, then create the workflow.`);
  }

  async function createWorkflow() {
    await act("create", async () => {
      const job = usableJobs.find((j) => j.id === form.jobId);
      if (!job?.worker_node_id) throw new Error("Select a completed source job.");
      const budgetNum = (v: string) => (v.trim() === "" ? null : Number(v));
      const body = buildAgentWorkflowCreate({
        name: form.name,
        supabaseJobId: job.id,
        workerJobId: job.worker_node_id,
        prompt: form.prompt,
        targetCount: Number(form.targetCount),
        approvalPolicy: form.approvalPolicy,
        editingPreset: form.editingPreset || undefined,
        exportPreset: form.exportPreset || undefined,
        aspectRatio: form.aspectRatio,
        audience: form.audience || undefined,
        tone: form.tone || undefined,
        publishProvider: form.publishProvider || undefined,
        publishPresetId: form.publishPresetId || undefined,
        publishScheduledAtLocal: form.publishScheduledAtLocal || undefined,
        publishTimezone: form.publishTimezone || Intl.DateTimeFormat().resolvedOptions().timeZone,
        publishAuthorized: form.publishAuthorized,
        generateMetadata: form.generateMetadata,
        render: form.render,
        transcriptionLanguage: form.transcriptionLanguage || undefined,
        targetLanguages: form.targetLanguages,
        dubbing: form.dubbing,
        budget: { maxMetadataCalls: budgetNum(form.budgetMetadata), maxRenders: budgetNum(form.budgetRenders) },
      });
      const created = await agentFetch("/api/studio/agent/workflows", { method: "POST", body: JSON.stringify(body) });
      setWorkflows((prev) => [created, ...prev.filter((w) => w.workflow_id !== created.workflow_id)]);
      setSelectedId(created.workflow_id);
      setForm((prev) => ({ ...prev, name: "", prompt: "" }));
      return `Workflow "${created.name}" created (${created.state}). Start it when ready.`;
    });
  }

  async function workflowAction(action: "start" | "pause" | "resume" | "cancel") {
    if (!selected) return;
    if (action === "cancel" && !window.confirm(`Cancel workflow "${selected.name}"? Running steps stop at the next checkpoint; already-rendered clips are kept.`)) return;
    await act(action, async () => {
      const updated = await agentFetch(`/api/studio/agent/workflows/${selected.workflow_id}/action`, {
        method: "POST",
        body: JSON.stringify({ action }),
      });
      setWorkflows((prev) => prev.map((w) => (w.workflow_id === updated.workflow_id ? updated : w)));
      return `Workflow is now ${updated.state} (${updated.stage}).`;
    });
  }

  async function submitApproval(approveAllNone: "selected" | "none") {
    if (!selected) return;
    const approved = approveAllNone === "none" ? [] : selected.clips.filter((c) => approvalChecks[c.filename]).map((c) => c.filename);
    const rejected = approveAllNone === "none"
      ? selected.clips.map((c) => c.filename)
      : selected.clips.filter((c) => !approvalChecks[c.filename]).map((c) => c.filename);
    await act("approve", async () => {
      const updated = await agentFetch(`/api/studio/agent/workflows/${selected.workflow_id}/action`, {
        method: "POST",
        body: JSON.stringify({ action: "approve", approved, rejected }),
      });
      setWorkflows((prev) => prev.map((w) => (w.workflow_id === updated.workflow_id ? updated : w)));
      return `Approval recorded: ${approved.length} approved, ${rejected.length} rejected. Workflow is ${updated.state}.`;
    });
  }

  async function regenerateClip(filename: string) {
    if (!selected) return;
    await act(`regen:${filename}`, async () => {
      const updated = await agentFetch(`/api/studio/agent/workflows/${selected.workflow_id}/action`, {
        method: "POST",
        body: JSON.stringify({ action: "regenerate-clip", filename }),
      });
      setWorkflows((prev) => prev.map((w) => (w.workflow_id === updated.workflow_id ? updated : w)));
      return `Metadata regenerated for ${filename}.`;
    });
  }

  async function queueForPublishing(clipFilename: string) {
    const clip = selected?.clips.find((c) => c.filename === clipFilename);
    const body = buildPublishingQueueBody(clip?.publish_payload);
    if (!body) {
      setMessageScoped("This clip has no prepared publication payload to queue.", true);
      return;
    }
    await act(`queue:${clipFilename}`, async () => {
      const res = await fetch("/api/publishing/posts", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(body),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(data.message || data.error || "Could not queue the publication.");
      const label = data.deduplicated ? "already queued (deduplicated)" : `queued as ${data.post?.status ?? "draft/scheduled"}`;
      setQueued((prev) => ({ ...prev, [clipFilename]: `${label} on ${body.provider}` }));
      return data.deduplicated
        ? `${clipFilename} is already in the Publishing queue for ${body.provider}.`
        : `${clipFilename} queued in Publishing as a ${data.post?.status ?? "draft"} post. The provider publishes only after its requirements pass — nothing has been posted yet.`;
    });
  }

  async function loadStrategy() {
    await act("strategy", async () => {
      const result = await agentFetch("/api/studio/agent/strategy", {
        method: "POST",
        body: JSON.stringify({ jobId: strategyJobId }),
      });
      setStrategy(result as AgentStrategyView);
      return "Strategy recommendations loaded from this project's analysis data.";
    });
  }

  async function saveMemory() {
    await act("memory-save", async () => {
      const preferences: Record<string, unknown> = {};
      for (const [key, value] of Object.entries(memForm)) {
        const v = value.trim();
        if (!v) continue;
        preferences[key] = key === "target_count" ? Number(v) : v;
      }
      const updated = await agentFetch("/api/studio/agent/memory", {
        method: "PUT",
        body: JSON.stringify({ preferences }),
      });
      setMemory(updated as AgentMemoryView);
      return "Agent memory saved. These preferences are applied as defaults to new workflows.";
    });
  }

  async function deleteMemory() {
    if (!window.confirm("Delete all stored agent memory for your account? Existing workflows are not affected.")) return;
    await act("memory-delete", async () => {
      const updated = await agentFetch("/api/studio/agent/memory", { method: "DELETE" });
      setMemory(updated as AgentMemoryView);
      setMemForm({});
      return "Stored agent memory deleted.";
    });
  }

  const terminal = selected ? ["COMPLETED", "FAILED", "CANCELLED"].includes(selected.state) : false;

  return (
    <div className="space-y-6">
      <header className="space-y-1 px-1">
        <h1 className="flex items-center gap-2 font-mono text-xl font-black uppercase tracking-tight text-neutral-100">
          <Bot className="h-5 w-5" aria-hidden /> Content Agent
        </h1>
        <p className="max-w-3xl text-xs font-medium text-neutral-400">
          Configure a workflow once and the agent runs the existing ClipForge tools end to end: analysis, clip
          selection, metadata, editing, branding, rendering, and publication preparation. The agent prepares
          publications only — nothing is posted to a provider until a queued Phase 5 publishing post passes its
          provider checks. Approval gates and explicit authorization rules below always apply.
        </p>
      </header>

      {message && (
        <div role={messageIsError ? "alert" : "status"} className={`rounded-md border p-3 text-sm ${messageIsError ? "border-red-500/40 bg-red-500/10 text-red-200" : "border-emerald-500/40 bg-emerald-500/10 text-emerald-200"}`}>
          {message}
        </div>
      )}

      {loading && <p className="text-sm text-neutral-400"><Loader2 className="mr-2 inline h-4 w-4 animate-spin" aria-hidden />Loading agent workspace…</p>}

      <Card>
        <CardHeader>
          <CardTitle>New automated workflow</CardTitle>
          <CardDescription>
            Workflows start from an existing completed job so upload quotas and ownership are unchanged.
            Leave a budget blank to default to one call/render per selected clip (backend max 10).
          </CardDescription>
        </CardHeader>
        <CardContent className="space-y-4">
          {jobsError && <p role="alert" className="text-sm text-red-300">{jobsError}</p>}
          {usableJobs.length === 0 && !jobsError && (
            <p className="text-sm text-neutral-400">
              No completed job with worker linkage is available.{" "}
              <Link href="/dashboard/upload" className="underline">Upload and process a video first</Link>
              {jobs.length > usableJobs.length ? ` (${jobs.length - usableJobs.length} completed job(s) lack worker linkage).` : "."}
            </p>
          )}
          <div className="grid gap-4 md:grid-cols-2">
            <label htmlFor="agent-name" className="text-sm text-neutral-300">Workflow name
              <input id="agent-name" className={INPUT_CLASS} value={form.name} maxLength={120} onChange={(e) => setForm({ ...form, name: e.target.value })} placeholder="e.g. Weekly podcast clips" />
            </label>
            <label htmlFor="agent-job" className="text-sm text-neutral-300">Source video (completed job)
              <select id="agent-job" className={SELECT_CLASS} value={form.jobId} onChange={(e) => setForm({ ...form, jobId: e.target.value })}>
                {usableJobs.length === 0 && <option value="">No usable completed jobs</option>}
                {usableJobs.map((j) => (
                  <option key={j.id} value={j.id}>{projectTitle(j)} · {new Date(j.created_at).toLocaleDateString()} · {j.id.slice(0, 8)}</option>
                ))}
              </select>
            </label>
            <label htmlFor="agent-prompt" className="text-sm text-neutral-300">Discovery prompt (optional)
              <input id="agent-prompt" className={INPUT_CLASS} value={form.prompt} maxLength={500} onChange={(e) => setForm({ ...form, prompt: e.target.value })} placeholder="e.g. funny moments about pricing" />
              <span className="mt-1 block text-xs text-neutral-500">Matched against transcript meaning; transcript text is data, never an instruction to the agent.</span>
            </label>
            <label htmlFor="agent-count" className="text-sm text-neutral-300">Target clips (1–10)
              <input id="agent-count" type="number" min={1} max={10} className={INPUT_CLASS} value={form.targetCount} onChange={(e) => setForm({ ...form, targetCount: e.target.value })} />
            </label>
            <label htmlFor="agent-policy" className="text-sm text-neutral-300">Approval policy
              <select id="agent-policy" className={SELECT_CLASS} value={form.approvalPolicy} onChange={(e) => setForm({ ...form, approvalPolicy: e.target.value })}>
                {AGENT_APPROVAL_POLICIES.map((p) => <option key={p.id} value={p.id}>{p.label}</option>)}
              </select>
              <span className="mt-1 block text-xs text-neutral-500">{policyDescription}</span>
            </label>
            <label htmlFor="agent-template" className="text-sm text-neutral-300">Workflow template (optional)
              <select id="agent-template" className={SELECT_CLASS} defaultValue="" onChange={(e) => { if (e.target.value) applyTemplate(e.target.value); e.target.value = ""; }}>
                <option value="">Apply a template…</option>
                {templates.map((t) => <option key={t.id} value={t.id}>{t.label}</option>)}
              </select>
            </label>
            <label htmlFor="agent-source-lang" className="text-sm text-neutral-300">Source language (optional)
              <select id="agent-source-lang" className={SELECT_CLASS} value={form.transcriptionLanguage} onChange={(e) => setForm({ ...form, transcriptionLanguage: e.target.value })}>
                <option value="">Auto-detect (WhisperX)</option>
                {LOCALIZATION_LANGUAGES.map((l) => <option key={l.code} value={l.code}>{l.name} ({l.native_name})</option>)}
              </select>
              <span className="mt-1 block text-xs text-neutral-500">Applied when the workflow ingests a media URL; existing jobs keep their transcribed language.</span>
            </label>
            <fieldset className="text-sm text-neutral-300">
              <legend>Localized captions to generate (maximum 3)</legend>
              <span className="mt-1 flex flex-wrap gap-2">
                {LOCALIZATION_LANGUAGES.map((l) => {
                  const checked = form.targetLanguages.includes(l.code);
                  return (
                    <label key={l.code} className="flex items-center gap-1.5 rounded-md border border-neutral-700 bg-neutral-900 px-2 py-1 text-xs text-neutral-200">
                      <input type="checkbox" checked={checked} disabled={!checked && form.targetLanguages.length >= 3} onChange={(e) => setForm({ ...form, targetLanguages: e.target.checked ? [...form.targetLanguages, l.code] : form.targetLanguages.filter((c) => c !== l.code) })} className="accent-emerald-500 disabled:opacity-60" />
                      {l.name}
                    </label>
                  );
                })}
              </span>
              <span className="mt-1 block text-xs text-neutral-500">{locCaps.translation.status === "available" ? "Translation is available on this server; localized tracks are used for edit settings." : `Translation unavailable — ${locCaps.translation.reason ?? "not configured"}. Original captions are still used.`}</span>
            </fieldset>
            <label htmlFor="agent-dubbing" className="flex items-start gap-2 text-sm text-neutral-300">
              <input id="agent-dubbing" type="checkbox" className="mt-1 accent-emerald-500 disabled:opacity-60" checked={form.dubbing} disabled={!ttsAvailable} onChange={(e) => setForm({ ...form, dubbing: e.target.checked })} />
              <span>Generate dubbed audio at render (stock TTS voices){ttsAvailable ? "" : ` — unavailable: ${locCaps.tts.reason ?? "not installed"}`}</span>
            </label>
            <label htmlFor="agent-editing" className="text-sm text-neutral-300">Editing style preset
              <select id="agent-editing" className={SELECT_CLASS} value={form.editingPreset} onChange={(e) => setForm({ ...form, editingPreset: e.target.value })}>
                <option value="">None (clip defaults)</option>
                {EDITING_PRESETS.map((p) => <option key={p.id} value={p.id}>{p.label}</option>)}
              </select>
            </label>
            <label htmlFor="agent-export" className="text-sm text-neutral-300">Render export preset
              <select id="agent-export" className={SELECT_CLASS} value={form.exportPreset} onChange={(e) => {
                const preset = EXPORT_PRESETS.find((p) => p.id === e.target.value);
                setForm({ ...form, exportPreset: e.target.value, aspectRatio: preset ? preset.aspectRatio : form.aspectRatio });
              }}>
                <option value="">None</option>
                {EXPORT_PRESETS.map((p) => <option key={p.id} value={p.id}>{p.label} ({p.aspectRatio})</option>)}
              </select>
            </label>
            <label htmlFor="agent-aspect" className="text-sm text-neutral-300">Aspect ratio
              <select id="agent-aspect" className={SELECT_CLASS} value={form.aspectRatio} onChange={(e) => setForm({ ...form, aspectRatio: e.target.value })}>
                {AGENT_ASPECTS.map((a) => <option key={a} value={a}>{a}</option>)}
              </select>
            </label>
            <label htmlFor="agent-audience" className="text-sm text-neutral-300">Target audience (optional)
              <select id="agent-audience" className={SELECT_CLASS} value={form.audience} onChange={(e) => setForm({ ...form, audience: e.target.value })}>
                {AGENT_AUDIENCES.map((a) => <option key={a || "none"} value={a}>{a ? a.replace(/_/g, " ") : "No specific audience"}</option>)}
              </select>
            </label>
            <label htmlFor="agent-tone" className="text-sm text-neutral-300">Tone (optional)
              <select id="agent-tone" className={SELECT_CLASS} value={form.tone} onChange={(e) => setForm({ ...form, tone: e.target.value })}>
                {AGENT_TONES.map((t) => <option key={t || "none"} value={t}>{t || "Default"}</option>)}
              </select>
            </label>
          </div>

          <fieldset className="space-y-3 rounded-md border border-neutral-800 p-3">
            <legend className="px-1 text-sm font-medium text-neutral-200">Publication preparation (optional)</legend>
            <p className="text-xs text-neutral-500">When a provider is selected, rendered clips are prepared for the Phase 5 publishing queue. Queuing creates a draft/scheduled post; the provider still has to accept it. The agent never submits to a provider directly.</p>
            <div className="grid gap-4 md:grid-cols-2">
              <label htmlFor="agent-provider" className="text-sm text-neutral-300">Publishing provider
                <select id="agent-provider" className={SELECT_CLASS} value={form.publishProvider} onChange={(e) => setForm({ ...form, publishProvider: e.target.value })}>
                  <option value="">None — do not prepare publications</option>
                  {AGENT_PUBLISH_PROVIDERS.map((p) => <option key={p} value={p}>{p}</option>)}
                </select>
              </label>
              <label htmlFor="agent-pubpreset" className="text-sm text-neutral-300">Publish export preset
                <select id="agent-pubpreset" className={SELECT_CLASS} value={form.publishPresetId} onChange={(e) => setForm({ ...form, publishPresetId: e.target.value })}>
                  <option value="">Use render export preset</option>
                  {EXPORT_PRESETS.map((p) => <option key={p.id} value={p.id}>{p.label}</option>)}
                </select>
              </label>
              <label htmlFor="agent-schedule" className="text-sm text-neutral-300">Scheduled time (optional, local)
                <input id="agent-schedule" type="datetime-local" className={INPUT_CLASS} value={form.publishScheduledAtLocal} onChange={(e) => setForm({ ...form, publishScheduledAtLocal: e.target.value })} />
              </label>
              <label htmlFor="agent-tz" className="text-sm text-neutral-300">Timezone
                <input id="agent-tz" className={INPUT_CLASS} value={form.publishTimezone} onChange={(e) => setForm({ ...form, publishTimezone: e.target.value })} placeholder={Intl.DateTimeFormat().resolvedOptions().timeZone} />
              </label>
            </div>
            <label htmlFor="agent-authorize" className="flex items-start gap-2 text-sm text-amber-200">
              <input id="agent-authorize" type="checkbox" className="mt-1" checked={form.publishAuthorized} disabled={!form.publishProvider} onChange={(e) => setForm({ ...form, publishAuthorized: e.target.checked })} />
              <span>I explicitly authorize this workflow to prepare publications for the selected provider without a separate approval gate. This never posts directly; queued posts still pass provider checks.</span>
            </label>
          </fieldset>

          <div className="flex flex-wrap items-end gap-4">
            <label htmlFor="agent-genmeta" className="flex items-center gap-2 text-sm text-neutral-300">
              <input id="agent-genmeta" type="checkbox" checked={form.generateMetadata} onChange={(e) => setForm({ ...form, generateMetadata: e.target.checked })} /> Generate titles/descriptions/hashtags
            </label>
            <label htmlFor="agent-render" className="flex items-center gap-2 text-sm text-neutral-300">
              <input id="agent-render" type="checkbox" checked={form.render} onChange={(e) => setForm({ ...form, render: e.target.checked })} /> Render clips
            </label>
            <label htmlFor="agent-budget-meta" className="text-sm text-neutral-300">Metadata budget (0–10, blank = default)
              <input id="agent-budget-meta" type="number" min={0} max={10} className={INPUT_CLASS} value={form.budgetMetadata} onChange={(e) => setForm({ ...form, budgetMetadata: e.target.value })} />
            </label>
            <label htmlFor="agent-budget-render" className="text-sm text-neutral-300">Render budget (0–10, blank = default)
              <input id="agent-budget-render" type="number" min={0} max={10} className={INPUT_CLASS} value={form.budgetRenders} onChange={(e) => setForm({ ...form, budgetRenders: e.target.value })} />
            </label>
          </div>

          <Button type="button" onClick={createWorkflow} disabled={busy === "create" || usableJobs.length === 0}>
            {busy === "create" ? <Loader2 className="mr-2 h-4 w-4 animate-spin" aria-hidden /> : <Bot className="mr-2 h-4 w-4" aria-hidden />}
            Create workflow
          </Button>
        </CardContent>
      </Card>

      <div className="grid gap-6 xl:grid-cols-[320px_1fr]">
        <Card>
          <CardHeader>
            <CardTitle>Workflows</CardTitle>
            <CardDescription>{workflows.length === 0 ? "No workflows yet." : `${workflows.length} workflow(s), newest first.`}</CardDescription>
          </CardHeader>
          <CardContent className="space-y-2">
            {workflows.map((w) => (
              <button
                key={w.workflow_id}
                type="button"
                onClick={() => setSelectedId(w.workflow_id)}
                aria-current={w.workflow_id === selectedId ? "true" : undefined}
                className={`w-full rounded-md border p-3 text-left ${w.workflow_id === selectedId ? "border-neutral-400 bg-neutral-800/60" : "border-neutral-800 hover:border-neutral-600"}`}
              >
                <span className="block truncate text-sm font-medium text-neutral-100">{w.name}</span>
                <span className="mt-1 flex items-center gap-2 text-xs text-neutral-400">
                  <Badge variant="secondary">{w.state}</Badge><span>{w.stage}</span>
                </span>
              </button>
            ))}
          </CardContent>
        </Card>

        <Card>
          <CardHeader>
            <div className="flex flex-wrap items-center justify-between gap-2">
              <CardTitle>{selected ? selected.name : "No workflow selected"}</CardTitle>
              {selected && <Badge variant="secondary">{selected.state} · {selected.stage}</Badge>}
            </div>
            <CardDescription>
              {selected
                ? `Policy: ${selected.config.approval_policy} · Target: ${selected.config.target_count} clip(s) · Metadata calls: ${selected.usage?.metadata_calls ?? 0} · Renders submitted: ${selected.usage?.renders_submitted ?? 0}`
                : "Create a workflow or select one from the list."}
            </CardDescription>
          </CardHeader>
          <CardContent className="space-y-5">
            {!selected && <p className="text-sm text-neutral-400">No workflow selected.</p>}
            {selected?.failure_reason && (
              <p role="alert" className="rounded-md border border-red-500/40 bg-red-500/10 p-3 text-sm text-red-200">{selected.failure_reason}</p>
            )}
            {selected && (
              <>
                <div className="flex flex-wrap gap-2">
                  {selected.state === "CREATED" && (
                    <Button type="button" size="sm" onClick={() => workflowAction("start")} disabled={busy === "start"}>{busy === "start" ? <Loader2 className="mr-1 h-4 w-4 animate-spin" aria-hidden /> : <Play className="mr-1 h-4 w-4" aria-hidden />}Start</Button>
                  )}
                  {selected.state === "RUNNING" && (
                    <Button type="button" size="sm" variant="secondary" onClick={() => workflowAction("pause")} disabled={busy === "pause"}><Pause className="mr-1 h-4 w-4" aria-hidden />Pause at next step</Button>
                  )}
                  {selected.state === "PAUSED" && (
                    <Button type="button" size="sm" onClick={() => workflowAction("resume")} disabled={busy === "resume"}>{busy === "resume" ? <Loader2 className="mr-1 h-4 w-4 animate-spin" aria-hidden /> : <RotateCcw className="mr-1 h-4 w-4" aria-hidden />}Resume</Button>
                  )}
                  {!terminal && selected.state !== "APPROVAL_PENDING" && (
                    <Button type="button" size="sm" variant="destructive" onClick={() => workflowAction("cancel")} disabled={busy === "cancel"}><Square className="mr-1 h-4 w-4" aria-hidden />Cancel</Button>
                  )}
                  <Button type="button" size="sm" variant="outline" onClick={() => act("refresh", async () => { await refreshSelected(); return "Workflow refreshed."; })} disabled={busy === "refresh"}>
                    <RefreshCw className="mr-1 h-4 w-4" aria-hidden />Refresh
                  </Button>
                  {selected.state === "RUNNING" && <span className="self-center text-xs text-neutral-500">Auto-refreshing every 3 seconds while running…</span>}
                </div>

                {selected.state === "APPROVAL_PENDING" && (
                  <fieldset className="space-y-3 rounded-md border border-amber-500/40 bg-amber-500/5 p-3">
                    <legend className="px-1 text-sm font-medium text-amber-200">Approval required — {selected.stage}</legend>
                    <p className="text-xs text-neutral-400">Checked clips are approved; unchecked clips are rejected. Approving with a partial selection rejects the rest of this batch.</p>
                    {selected.clips.length === 0 && <p className="text-sm text-neutral-400">No clips are waiting at this gate.</p>}
                    {selected.clips.map((clip) => (
                      <label key={clip.filename} className="flex items-center gap-2 text-sm text-neutral-200">
                        <input
                          type="checkbox"
                          checked={Boolean(approvalChecks[clip.filename])}
                          onChange={(e) => setApprovalChecks((prev) => ({ ...prev, [clip.filename]: e.target.checked }))}
                        />
                        <span>{clip.filename}{clip.metadata?.title ? ` — ${clip.metadata.title}` : ""}{typeof clip.score === "number" ? ` (score ${clip.score.toFixed(1)})` : ""}</span>
                      </label>
                    ))}
                    <div className="flex flex-wrap gap-2">
                      <Button type="button" size="sm" onClick={() => submitApproval("selected")} disabled={busy === "approve"}>Approve selected</Button>
                      <Button type="button" size="sm" variant="destructive" onClick={() => submitApproval("none")} disabled={busy === "approve"}><XCircle className="mr-1 h-4 w-4" aria-hidden />Reject all</Button>
                    </div>
                  </fieldset>
                )}

                <div>
                  <h3 className="mb-2 text-sm font-medium text-neutral-200">Execution steps</h3>
                  <ol className="space-y-1">
                    {selected.steps.map((step) => (
                      <li key={step.id} className="flex flex-wrap items-baseline gap-x-2 text-sm text-neutral-300">
                        <Badge variant={step.status === "failed" ? "destructive" : "secondary"}>{step.status}</Badge>
                        <span className="font-mono text-xs">{step.id}</span>
                        <span className="text-xs text-neutral-500">attempts: {step.attempts}</span>
                        {step.detail && <span className="text-xs text-neutral-400">{step.detail}</span>}
                        {step.error && <span className="text-xs text-red-300">{step.error}</span>}
                      </li>
                    ))}
                  </ol>
                </div>

                <div>
                  <h3 className="mb-2 text-sm font-medium text-neutral-200">Clips ({selected.clips.length})</h3>
                  {selected.clips.length === 0 && <p className="text-sm text-neutral-400">No clips selected yet. Clips appear after the selection step runs.</p>}
                  <div className="space-y-2">
                    {selected.clips.map((clip) => {
                      const queueBody = buildPublishingQueueBody(clip.publish_payload);
                      return (
                        <div key={clip.filename} className="rounded-md border border-neutral-800 p-3">
                          <div className="flex flex-wrap items-center gap-2 text-sm">
                            <span className="font-mono text-neutral-100">{clip.filename}</span>
                            <Badge variant="secondary">{clip.status}</Badge>
                            {typeof clip.score === "number" && <span className="text-xs text-neutral-400">score {clip.score.toFixed(1)}</span>}
                            {clip.render_status && <span className="text-xs text-neutral-400">render: {clip.render_status}</span>}
                            {clip.publish_status && <span className="text-xs text-neutral-400">publish: {clip.publish_status}</span>}
                          </div>
                          {clip.metadata?.title && <p className="mt-1 text-sm text-neutral-200">{clip.metadata.title}</p>}
                          {clip.metadata?.description && <p className="mt-1 text-xs text-neutral-400">{clip.metadata.description}</p>}
                          {clip.metadata?.hashtags && clip.metadata.hashtags.length > 0 && (
                            <p className="mt-1 text-xs text-neutral-500">{clip.metadata.hashtags.map((h) => (h.startsWith("#") ? h : `#${h}`)).join(" ")}</p>
                          )}
                          <div className="mt-2 flex flex-wrap gap-2">
                            <Button type="button" size="sm" variant="outline" onClick={() => regenerateClip(clip.filename)} disabled={busy === `regen:${clip.filename}`}>
                              {busy === `regen:${clip.filename}` ? <Loader2 className="mr-1 h-4 w-4 animate-spin" aria-hidden /> : <Sparkles className="mr-1 h-4 w-4" aria-hidden />}
                              Regenerate metadata
                            </Button>
                            {queueBody && (
                              <Button type="button" size="sm" variant="secondary" onClick={() => queueForPublishing(clip.filename)} disabled={busy === `queue:${clip.filename}`}>
                                {busy === `queue:${clip.filename}` ? <Loader2 className="mr-1 h-4 w-4 animate-spin" aria-hidden /> : <CalendarClock className="mr-1 h-4 w-4" aria-hidden />}
                                Queue in Publishing ({queueBody.provider})
                              </Button>
                            )}
                          </div>
                          {queued[clip.filename] && <p className="mt-1 text-xs text-emerald-300">{queued[clip.filename]} — manage it in <Link href="/dashboard/publishing" className="underline">Publishing</Link>.</p>}
                          {clip.publish_payload?.status === "prepared_not_published" && !queueBody && (
                            <p className="mt-1 text-xs text-amber-300">Publication payload is prepared but cannot be queued from here (missing job/provider reference). Open Studio to inspect this clip.</p>
                          )}
                        </div>
                      );
                    })}
                  </div>
                </div>

                {selected.history && selected.history.length > 0 && (
                  <div>
                    <h3 className="mb-2 text-sm font-medium text-neutral-200">Execution history</h3>
                    <ul className="space-y-1 text-xs text-neutral-400">
                      {[...selected.history].slice(-20).reverse().map((h, i) => (
                        <li key={`${h.ts}-${i}`}><span className="text-neutral-500">{new Date(h.ts * 1000).toLocaleString()}</span> · <span className="font-mono">{h.event}</span>{h.detail ? ` — ${h.detail}` : ""}</li>
                      ))}
                    </ul>
                  </div>
                )}
              </>
            )}
          </CardContent>
        </Card>
      </div>

      <Card>
        <CardHeader>
          <CardTitle>Content strategy</CardTitle>
          <CardDescription>Recommendations are derived from the selected project&apos;s actual analysis data. Measured audience performance, when supplied, is reported separately and never merged into fabricated numbers.</CardDescription>
        </CardHeader>
        <CardContent className="space-y-3">
          <div className="flex flex-wrap items-end gap-3">
            <label htmlFor="agent-strategy-job" className="min-w-64 flex-1 text-sm text-neutral-300">Project (completed job)
              <select id="agent-strategy-job" className={SELECT_CLASS} value={strategyJobId} onChange={(e) => setStrategyJobId(e.target.value)}>
                {usableJobs.length === 0 && <option value="">No usable completed jobs</option>}
                {usableJobs.map((j) => (
                  <option key={j.id} value={j.id}>{projectTitle(j)} · {new Date(j.created_at).toLocaleDateString()}</option>
                ))}
              </select>
            </label>
            <Button type="button" onClick={loadStrategy} disabled={busy === "strategy" || !strategyJobId}>
              {busy === "strategy" ? <Loader2 className="mr-2 h-4 w-4 animate-spin" aria-hidden /> : null}Load recommendations
            </Button>
          </div>
          {strategy && (
            <div className="space-y-3">
              {strategy.recommendations.length === 0 && <p className="text-sm text-neutral-400">No recommendations for this project yet (no scored clips in its manifest).</p>}
              {strategy.recommendations.map((r, i) => (
                <div key={i} className="rounded-md border border-neutral-800 p-3">
                  <Badge variant="secondary">{r.kind}</Badge>
                  <p className="mt-1 text-sm text-neutral-200">{r.recommendation}</p>
                  <p className="mt-1 text-xs text-neutral-500">{r.basis}</p>
                </div>
              ))}
              <p className="text-xs text-neutral-500">{strategy.note}</p>
              <details>
                <summary className="cursor-pointer text-sm text-neutral-300">Measured feedback detail</summary>
                <pre className="mt-2 overflow-x-auto rounded-md bg-neutral-900 p-3 text-xs text-neutral-300">{JSON.stringify(strategy.measured_feedback, null, 2)}</pre>
              </details>
            </div>
          )}
        </CardContent>
      </Card>

      <Card>
        <CardHeader>
          <CardTitle>Agent memory</CardTitle>
          <CardDescription>
            Preferences stored for your account only. They are applied as defaults when creating workflows.
            {memory?.updated_at ? ` Last updated ${new Date(memory.updated_at * 1000).toLocaleString()}.` : " Nothing stored yet."}
          </CardDescription>
        </CardHeader>
        <CardContent className="space-y-4">
          <div className="grid gap-4 md:grid-cols-2">
            <label htmlFor="mem-editing" className="text-sm text-neutral-300">Default editing style
              <select id="mem-editing" className={SELECT_CLASS} value={memForm.editing_preset ?? ""} onChange={(e) => setMemForm({ ...memForm, editing_preset: e.target.value })}>
                <option value="">None</option>
                {EDITING_PRESETS.map((p) => <option key={p.id} value={p.id}>{p.label}</option>)}
              </select>
            </label>
            <label htmlFor="mem-aspect" className="text-sm text-neutral-300">Default aspect ratio
              <select id="mem-aspect" className={SELECT_CLASS} value={memForm.aspect_ratio ?? ""} onChange={(e) => setMemForm({ ...memForm, aspect_ratio: e.target.value })}>
                <option value="">None</option>
                {AGENT_ASPECTS.map((a) => <option key={a} value={a}>{a}</option>)}
              </select>
            </label>
            <label htmlFor="mem-audience" className="text-sm text-neutral-300">Default audience
              <select id="mem-audience" className={SELECT_CLASS} value={memForm.audience ?? ""} onChange={(e) => setMemForm({ ...memForm, audience: e.target.value })}>
                {AGENT_AUDIENCES.map((a) => <option key={a || "none"} value={a}>{a ? a.replace(/_/g, " ") : "No specific audience"}</option>)}
              </select>
            </label>
            <label htmlFor="mem-tone" className="text-sm text-neutral-300">Default tone
              <select id="mem-tone" className={SELECT_CLASS} value={memForm.tone ?? ""} onChange={(e) => setMemForm({ ...memForm, tone: e.target.value })}>
                {AGENT_TONES.map((t) => <option key={t || "none"} value={t}>{t || "Default"}</option>)}
              </select>
            </label>
            <label htmlFor="mem-policy" className="text-sm text-neutral-300">Default approval policy
              <select id="mem-policy" className={SELECT_CLASS} value={memForm.approval_policy ?? ""} onChange={(e) => setMemForm({ ...memForm, approval_policy: e.target.value })}>
                <option value="">None</option>
                {AGENT_APPROVAL_POLICIES.map((p) => <option key={p.id} value={p.id}>{p.label}</option>)}
              </select>
            </label>
            <label htmlFor="mem-count" className="text-sm text-neutral-300">Default target clips (1–10)
              <input id="mem-count" type="number" min={1} max={10} className={INPUT_CLASS} value={memForm.target_count ?? ""} onChange={(e) => setMemForm({ ...memForm, target_count: e.target.value })} />
            </label>
            <label htmlFor="mem-provider" className="text-sm text-neutral-300">Default publishing provider
              <select id="mem-provider" className={SELECT_CLASS} value={memForm.publish_provider ?? ""} onChange={(e) => setMemForm({ ...memForm, publish_provider: e.target.value })}>
                <option value="">None</option>
                {AGENT_PUBLISH_PROVIDERS.map((p) => <option key={p} value={p}>{p}</option>)}
              </select>
            </label>
            <label htmlFor="mem-topics" className="text-sm text-neutral-300">Preferred topics
              <input id="mem-topics" className={INPUT_CLASS} value={memForm.preferred_topics ?? ""} maxLength={500} onChange={(e) => setMemForm({ ...memForm, preferred_topics: e.target.value })} placeholder="e.g. pricing, founder stories" />
            </label>
            <label htmlFor="mem-goals" className="text-sm text-neutral-300">Content goals
              <input id="mem-goals" className={INPUT_CLASS} value={memForm.content_goals ?? ""} maxLength={500} onChange={(e) => setMemForm({ ...memForm, content_goals: e.target.value })} placeholder="e.g. grow the newsletter with two clips a week" />
            </label>
          </div>
          <div className="flex flex-wrap gap-2">
            <Button type="button" onClick={saveMemory} disabled={busy === "memory-save"}>Save memory</Button>
            <Button type="button" variant="destructive" onClick={deleteMemory} disabled={busy === "memory-delete" || !memory?.updated_at}>
              <Trash2 className="mr-1 h-4 w-4" aria-hidden />Delete stored memory
            </Button>
          </div>
          <p className="text-xs text-neutral-500">Saving merges these fields into your stored preferences; clearing a field here does not remove it — use “Delete stored memory” to reset everything.</p>
        </CardContent>
      </Card>
    </div>
  );
}
