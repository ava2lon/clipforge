"use client";

import { useCallback, useEffect, useMemo, useState } from "react";
import { createBrowserClient } from "@supabase/ssr";
import { Loader2, MessageSquare, Send } from "lucide-react";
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

type Review = {
  id: string;
  project_id: string;
  clip_name: string | null;
  deliverable_kind: string;
  deliverable_ref: string | null;
  version: number;
  status: string;
  requested_by: string;
  assignee_id: string | null;
  decision_by: string | null;
  decision_note: string | null;
  created_at: string;
};

type Comment = {
  id: string;
  body: string;
  clip_name: string | null;
  timestamp_seconds: number | null;
  author_id: string;
  created_at: string;
};

type Member = { user_id: string; email: string | null; role: string };

const selectClass =
  "w-full rounded-md border border-neutral-800 bg-neutral-900 px-2 py-1.5 text-xs text-neutral-100 focus:outline-none focus:ring-1 focus:ring-emerald-500";

const DECISIONS = [
  { value: "approved", label: "Approve" },
  { value: "rejected", label: "Reject" },
  { value: "changes_requested", label: "Request changes" },
] as const;

export function ReviewsPanel() {
  const [reviews, setReviews] = useState<Review[]>([]);
  const [comments, setComments] = useState<Comment[]>([]);
  const [projects, setProjects] = useState<{ id: string; title: string }[]>([]);
  const [members, setMembers] = useState<Member[]>([]);
  const [workspace, setWorkspace] = useState<WorkspaceSummary | null>(null);
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [migrationPending, setMigrationPending] = useState(false);
  const [userId, setUserId] = useState<string | null>(null);

  const [projectId, setProjectId] = useState("");
  const [clipName, setClipName] = useState("");
  const [kind, setKind] = useState("clip");
  const [assigneeId, setAssigneeId] = useState("");
  const [commentBody, setCommentBody] = useState("");
  const [commentTimestamp, setCommentTimestamp] = useState("");
  const [notes, setNotes] = useState<Record<string, string>>({});

  const supabase = useMemo(
    () => createBrowserClient(process.env.NEXT_PUBLIC_SUPABASE_URL!, process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY!),
    [],
  );

  const loadReviews = useCallback(async () => {
    try {
      const payload = await fetchWorkspaceJson<{ reviews: Review[] }>("/api/studio/collaboration/reviews");
      setReviews(payload.reviews ?? []);
    } catch (cause) {
      const message = cause instanceof Error ? cause.message : "Could not load reviews.";
      setError(message);
      if (message.includes("not installed")) setMigrationPending(true);
    }
  }, []);

  const loadComments = useCallback(async (pid: string) => {
    if (!pid) {
      setComments([]);
      return;
    }
    try {
      const payload = await fetchWorkspaceJson<{ comments: Comment[] }>(
        `/api/studio/collaboration/comments?project_id=${encodeURIComponent(pid)}`,
      );
      setComments(payload.comments ?? []);
    } catch {
      setComments([]);
    }
  }, []);

  useEffect(() => {
    let active = true;
    (async () => {
      setLoading(true);
      try {
        const { data: { user } } = await supabase.auth.getUser();
        if (active) setUserId(user?.id ?? null);
        const result = await fetchMyWorkspaces().catch(() => ({ workspaces: [] as WorkspaceSummary[], migrationPending: false }));
        if (!active) return;
        if (result.migrationPending) {
          setMigrationPending(true);
          setLoading(false);
          return;
        }
        const resolved = resolveSelectedWorkspace(result.workspaces, getSelectedWorkspaceId());
        setWorkspace(resolved);
        const { data } = await supabase.from("projects").select("id, title").order("created_at", { ascending: false }).limit(100);
        if (active) setProjects((data ?? []) as { id: string; title: string }[]);
        if (resolved) {
          try {
            const payload = await fetchWorkspaceJson<{ members: Member[] }>(`/api/studio/workspaces/${resolved.workspace_id}/members`);
            if (active) setMembers(payload.members ?? []);
          } catch {
            if (active) setMembers([]);
          }
        }
        await loadReviews();
      } catch (cause) {
        if (active) setError(cause instanceof Error ? cause.message : "Could not load reviews.");
      } finally {
        if (active) setLoading(false);
      }
    })();
    return () => {
      active = false;
    };
  }, [loadReviews, supabase]);

  async function submitForReview() {
    if (!projectId) return;
    setBusy(true);
    setError(null);
    try {
      await fetchWorkspaceJson("/api/studio/collaboration/reviews", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          project_id: projectId,
          clip_name: clipName.trim() || undefined,
          deliverable_kind: kind,
          assignee_id: assigneeId || undefined,
        }),
      });
      setClipName("");
      await loadReviews();
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "Could not submit for review.");
    } finally {
      setBusy(false);
    }
  }

  async function decide(review: Review, decision: string) {
    setBusy(true);
    setError(null);
    try {
      await fetchWorkspaceJson(`/api/studio/collaboration/reviews/${review.id}/decision`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ decision, note: notes[review.id]?.trim() || undefined }),
      });
      await loadReviews();
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "Could not record decision.");
    } finally {
      setBusy(false);
    }
  }

  async function postComment() {
    if (!projectId || !commentBody.trim()) return;
    setBusy(true);
    setError(null);
    try {
      await fetchWorkspaceJson("/api/studio/collaboration/comments", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          project_id: projectId,
          clip_name: clipName.trim() || undefined,
          timestamp_seconds: commentTimestamp ? Number(commentTimestamp) : undefined,
          body: commentBody.trim(),
        }),
      });
      setCommentBody("");
      setCommentTimestamp("");
      await loadComments(projectId);
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "Could not post comment.");
    } finally {
      setBusy(false);
    }
  }

  const projectTitle = useCallback(
    (id: string) => projects.find((p) => p.id === id)?.title ?? id.slice(0, 8),
    [projects],
  );

  if (migrationPending) {
    return (
      <Card className="border-amber-900/60 bg-neutral-950/60">
        <CardHeader>
          <CardTitle className="text-sm font-bold uppercase tracking-wide text-amber-200">Reviews not activated yet</CardTitle>
          <CardDescription className="text-xs text-neutral-400">
            Apply <code className="text-neutral-200">supabase/migrations/workspace_phase10.sql</code> in Supabase to enable
            comments and review approvals. Existing editing and rendering are unaffected.
          </CardDescription>
        </CardHeader>
      </Card>
    );
  }

  return (
    <div className="space-y-6">
      <div className="px-1">
        <h1 className="text-xl font-black uppercase font-mono tracking-tight text-neutral-100">Reviews</h1>
        <p className="text-xs font-medium text-neutral-400">
          Submit clips and edits for approval, decide on assigned work, and discuss at timestamps.
          Approval prepares the next production step — it never publishes by itself.
        </p>
      </div>

      {error ? <p className="rounded-lg border border-red-900/60 bg-red-950/30 px-3 py-2 text-xs text-red-300">{error}</p> : null}
      {loading ? (
        <p className="flex items-center gap-2 text-xs text-neutral-400"><Loader2 className="h-4 w-4 animate-spin" /> Loading reviews…</p>
      ) : null}

      <div className="grid gap-6 xl:grid-cols-2">
        <Card className="border-neutral-900 bg-neutral-950/60">
          <CardHeader>
            <CardTitle className="text-sm font-bold uppercase tracking-wide text-neutral-100">Submit for review</CardTitle>
            <CardDescription className="text-xs text-neutral-500">Editors submit deliverables; reviewers are notified in-app.</CardDescription>
          </CardHeader>
          <CardContent className="space-y-3">
            <div className="space-y-1">
              <Label htmlFor="review-project">Project</Label>
              <select id="review-project" className={selectClass} value={projectId} onChange={(e) => { setProjectId(e.target.value); void loadComments(e.target.value); }}>
                <option value="">Select project…</option>
                {projects.map((p) => <option key={p.id} value={p.id}>{p.title}</option>)}
              </select>
            </div>
            <div className="grid gap-3 sm:grid-cols-2">
              <div className="space-y-1">
                <Label htmlFor="review-clip">Clip name (optional)</Label>
                <Input id="review-clip" value={clipName} onChange={(e) => setClipName(e.target.value)} placeholder="clip-01.mp4" />
              </div>
              <div className="space-y-1">
                <Label htmlFor="review-kind">Deliverable</Label>
                <select id="review-kind" className={selectClass} value={kind} onChange={(e) => setKind(e.target.value)}>
                  <option value="clip">Clip</option>
                  <option value="edit">Edited video</option>
                  <option value="export">Export</option>
                  <option value="publish_prep">Publishing prep</option>
                </select>
              </div>
            </div>
            <div className="space-y-1">
              <Label htmlFor="review-assignee">Assign reviewer (optional)</Label>
              <select id="review-assignee" className={selectClass} value={assigneeId} onChange={(e) => setAssigneeId(e.target.value)}>
                <option value="">Unassigned</option>
                {members.map((m) => (
                  <option key={m.user_id} value={m.user_id}>{m.email ?? m.user_id.slice(0, 8)} ({m.role})</option>
                ))}
              </select>
              {workspace && members.length === 0 ? (
                <p className="text-[11px] text-neutral-600">No member directory available for your role in {workspace.name}.</p>
              ) : null}
            </div>
            <Button size="sm" disabled={busy || !projectId} onClick={() => void submitForReview()}>
              <Send className="mr-2 h-3.5 w-3.5" /> Submit for review
            </Button>
          </CardContent>
        </Card>

        <Card className="border-neutral-900 bg-neutral-950/60">
          <CardHeader>
            <CardTitle className="flex items-center gap-2 text-sm font-bold uppercase tracking-wide text-neutral-100">
              <MessageSquare className="h-4 w-4" /> Comments
            </CardTitle>
            <CardDescription className="text-xs text-neutral-500">
              Timestamped discussion for the selected project. Reviewers and editors can comment; viewers cannot.
            </CardDescription>
          </CardHeader>
          <CardContent className="space-y-3">
            <div className="space-y-2">
              {comments.length === 0 ? (
                <p className="text-xs text-neutral-600">{projectId ? "No comments on this project yet." : "Select a project above to see its comments."}</p>
              ) : comments.map((comment) => (
                <div key={comment.id} className="rounded-lg border border-neutral-900 bg-neutral-900/40 px-3 py-2 text-xs">
                  <p className="text-neutral-200">{comment.body}</p>
                  <p className="mt-1 text-[10px] text-neutral-600">
                    {comment.author_id === userId ? "You" : comment.author_id.slice(0, 8)}
                    {comment.clip_name ? ` · ${comment.clip_name}` : ""}
                    {comment.timestamp_seconds !== null ? ` · ${Number(comment.timestamp_seconds).toFixed(1)}s` : ""}
                    {" · "}{new Date(comment.created_at).toLocaleString()}
                  </p>
                </div>
              ))}
            </div>
            <div className="grid gap-3 border-t border-neutral-900 pt-3 sm:grid-cols-[1fr_8rem]">
              <div className="space-y-1">
                <Label htmlFor="comment-body">Add comment</Label>
                <Input id="comment-body" value={commentBody} onChange={(e) => setCommentBody(e.target.value)} placeholder="This opening needs more context…" />
              </div>
              <div className="space-y-1">
                <Label htmlFor="comment-ts">At seconds (optional)</Label>
                <Input id="comment-ts" type="number" min="0" step="0.1" value={commentTimestamp} onChange={(e) => setCommentTimestamp(e.target.value)} placeholder="12.5" />
              </div>
            </div>
            <Button size="sm" disabled={busy || !projectId || !commentBody.trim()} onClick={() => void postComment()}>
              Post comment
            </Button>
          </CardContent>
        </Card>
      </div>

      <Card className="border-neutral-900 bg-neutral-950/60">
        <CardHeader>
          <CardTitle className="text-sm font-bold uppercase tracking-wide text-neutral-100">Review queue</CardTitle>
          <CardDescription className="text-xs text-neutral-500">
            Requests assigned to you, submitted by you, or on projects you own. Decisions are recorded with reviewer and timestamp.
          </CardDescription>
        </CardHeader>
        <CardContent className="space-y-3">
          {reviews.length === 0 ? (
            <p className="text-xs text-neutral-600">No review requests yet.</p>
          ) : reviews.map((review) => {
            const canDecide = review.status === "pending" && (review.assignee_id === userId || review.requested_by === userId);
            return (
              <div key={review.id} className="space-y-2 rounded-lg border border-neutral-900 bg-neutral-900/40 px-3 py-2">
                <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
                  <span className="font-semibold text-neutral-100">
                    {projectTitle(review.project_id)}
                    {review.clip_name ? <span className="ml-2 font-normal text-neutral-400">{review.clip_name}</span> : null}
                  </span>
                  <span className="flex items-center gap-2">
                    <Badge className="bg-neutral-800 text-neutral-200">{review.deliverable_kind} v{review.version}</Badge>
                    <Badge className={review.status === "approved" ? "bg-emerald-900 text-emerald-200" : review.status === "pending" ? "bg-amber-900 text-amber-200" : "bg-neutral-800 text-neutral-200"}>
                      {review.status.replace("_", " ")}
                    </Badge>
                  </span>
                </div>
                <p className="text-[11px] text-neutral-600">
                  Requested {new Date(review.created_at).toLocaleString()}
                  {review.decision_note ? ` · “${review.decision_note}”` : ""}
                </p>
                {canDecide ? (
                  <div className="flex flex-wrap items-center gap-2">
                    <Input
                      aria-label="Decision note"
                      className="max-w-72 flex-1"
                      placeholder="Decision note (optional)"
                      value={notes[review.id] ?? ""}
                      onChange={(e) => setNotes((current) => ({ ...current, [review.id]: e.target.value }))}
                    />
                    {DECISIONS.map((d) => (
                      <Button key={d.value} size="sm" variant="outline" disabled={busy} onClick={() => void decide(review, d.value)}>
                        {d.label}
                      </Button>
                    ))}
                  </div>
                ) : review.status === "pending" ? (
                  <p className="text-[11px] text-neutral-600">Waiting on the assigned reviewer or a workspace admin.</p>
                ) : null}
              </div>
            );
          })}
        </CardContent>
      </Card>
    </div>
  );
}
