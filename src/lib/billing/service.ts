import "server-only";

/**
 * Phase 13 entitlement / usage / subscription service (server-only).
 *
 * Existing quota RPCs are authoritative for processing minutes. Monthly plan
 * allowances are mapped onto profiles.usage_quota_minutes via a per-subscription
 * offset (see BILLING.md): quota = offset + plan monthly + credit balance, so
 * RPC remaining = plan monthly - period used + credits remaining - reserved.
 * If the Phase 13 migration is not applied, entitlement resolution returns
 * null and callers fall back to legacy profile-quota behaviour (never mint
 * paid entitlements, never break existing free/personal workflows).
 */
import { randomUUID } from "node:crypto";
import { createAdminClient } from "@/lib/supabase/admin";
import { getMembership } from "@/lib/workspaces/access";
import { emitDeveloperEvent } from "@/lib/developer/events";
import {
  addMonths,
  entitlementNumber,
  isEntitled,
  periodEnd,
  profilePlanFor,
  quotaSyncValue,
  usageThresholdReached,
  type BillingInterval,
} from "./policy";
import { getBillingProvider, getBillingProviderByName, type BillingProviderName } from "./providers";

type Admin = ReturnType<typeof createAdminClient>;

export class BillingError extends Error {
  readonly status: number;
  constructor(message: string, status = 400) { super(message); this.status = status; }
}

export function isBillingMigrationPendingError(error: unknown): boolean {
  if (!error || typeof error !== "object") return false;
  const record = error as { code?: unknown; message?: unknown; details?: unknown; hint?: unknown };
  const code = typeof record.code === "string" ? record.code : "";
  if (["42P01", "42703", "PGRST205", "PGRST204"].includes(code)) return true;
  const text = `${String(record.message ?? "")} ${String(record.details ?? "")} ${String(record.hint ?? "")}`.toLowerCase();
  return /billing_|subscriptions|payment_transactions|credit_accounts|usage_events/.test(text)
    && /does not exist|could not find|schema cache|relation|column|table/.test(text);
}

export async function auditBilling(admin: Admin, input: {
  actorId?: string | null; actorKind?: string; userId?: string | null; workspaceId?: string | null;
  action: string; targetType?: string; targetId?: string; payload?: Record<string, unknown>;
}): Promise<void> {
  try {
    await admin.from("billing_audit_log").insert({
      actor_id: input.actorId ?? null,
      actor_kind: input.actorKind ?? "system",
      user_id: input.userId ?? null,
      workspace_id: input.workspaceId ?? null,
      action: input.action.slice(0, 80),
      target_type: input.targetType ?? null,
      target_id: input.targetId ?? null,
      payload: input.payload ?? {},
    });
  } catch { /* audit is best-effort when migration pending */ }
}

async function emitBilling(admin: Admin, input: {
  userId: string; workspaceId?: string | null; type: string; resourceType?: string; resourceId?: string;
  status?: string; correlationId?: string; payload?: Record<string, unknown>; dedupeKey: string;
}): Promise<void> {
  await emitDeveloperEvent(admin, { ...input, resourceType: input.resourceType ?? "billing" });
}

export async function loadPlan(admin: Admin, planKey: string): Promise<Record<string, any> | null> {
  const { data, error } = await admin.from("billing_plans").select("*").eq("key", planKey).maybeSingle();
  if (error) {
    if (isBillingMigrationPendingError(error)) return null;
    throw new BillingError("Could not load billing plan.", 503);
  }
  return data ?? null;
}

export async function listPlans(admin: Admin): Promise<Record<string, any>[]> {
  const { data, error } = await admin.from("billing_plans").select("*").eq("is_active", true).order("sort_order", { ascending: true });
  if (error) {
    if (isBillingMigrationPendingError(error)) return [];
    throw new BillingError("Could not load billing plans.", 503);
  }
  return (data ?? []) as Record<string, any>[];
}

async function loadProfile(admin: Admin, userId: string): Promise<Record<string, any> | null> {
  const { data } = await admin.from("profiles").select("id, plan, usage_quota_minutes, used_minutes, reserved_minutes").eq("id", userId).maybeSingle();
  return data ?? null;
}

function intValue(value: unknown, fallback = 0): number {
  return typeof value === "number" && Number.isFinite(value) ? Math.trunc(value) : fallback;
}

// ---------------------------------------------------------------------------
// Credits
// ---------------------------------------------------------------------------

export async function ensureCreditAccount(admin: Admin, userId: string, workspaceId: string | null): Promise<Record<string, any> | null> {
  let query = admin.from("credit_accounts").select("*");
  query = workspaceId ? query.eq("workspace_id", workspaceId) : query.eq("user_id", userId).is("workspace_id", null);
  const { data: existing, error } = await query.maybeSingle();
  if (error) {
    if (isBillingMigrationPendingError(error)) return null;
    throw new BillingError("Could not load credit account.", 503);
  }
  if (existing) return existing;
  const { data: inserted, error: insertError } = await admin.from("credit_accounts").insert({
    user_id: workspaceId ? userId : userId, workspace_id: workspaceId,
  }).select("*").single();
  if (insertError) {
    // Concurrent creation: re-read.
    let retry = admin.from("credit_accounts").select("*");
    retry = workspaceId ? retry.eq("workspace_id", workspaceId) : retry.eq("user_id", userId).is("workspace_id", null);
    const { data: again } = await retry.maybeSingle();
    if (again) return again;
    if (isBillingMigrationPendingError(insertError)) return null;
    throw new BillingError("Could not create credit account.", 503);
  }
  return inserted;
}

export async function creditBalance(admin: Admin, accountId: string): Promise<number> {
  const { data, error } = await admin.from("credit_transactions").select("delta_minutes").eq("account_id", accountId);
  if (error) return 0;
  return (data ?? []).reduce((sum: number, row: any) => sum + intValue(row.delta_minutes), 0);
}

/** FIFO expiry: negative transactions consume oldest grant lots first. */
export async function expireCreditsForAccount(admin: Admin, accountId: string, userId: string, workspaceId: string | null): Promise<number> {
  const { data: rows, error } = await admin.from("credit_transactions")
    .select("id, kind, delta_minutes, expires_at, created_at").eq("account_id", accountId)
    .order("created_at", { ascending: true }).limit(2000);
  if (error || !rows) return creditBalance(admin, accountId);
  type Lot = { id: string; remaining: number; expiresAt: string | null };
  const lots: Lot[] = [];
  const allocate = (amount: number) => {
    let left = amount;
    for (const lot of lots) {
      if (left <= 0) break;
      const take = Math.min(lot.remaining, left);
      lot.remaining -= take; left -= take;
    }
  };
  for (const row of rows as any[]) {
    const delta = intValue(row.delta_minutes);
    if (delta > 0) lots.push({ id: String(row.id), remaining: delta, expiresAt: row.expires_at ?? null });
    else if (delta < 0) allocate(-delta);
  }
  const now = Date.now();
  for (const lot of lots) {
    if (lot.remaining > 0 && lot.expiresAt && new Date(lot.expiresAt).getTime() <= now) {
      const { error: rpcError } = await admin.rpc("apply_credit_transaction", {
        p_account_id: accountId, p_user_id: userId, p_workspace_id: workspaceId,
        p_kind: "expire", p_delta: -lot.remaining, p_dedupe_key: `expire:${lot.id}`,
      });
      if (!rpcError) {
        await auditBilling(admin, { actorKind: "system", userId, workspaceId, action: "credits.expired", targetType: "credit_account", targetId: accountId, payload: { minutes: lot.remaining, grant_id: lot.id } });
      }
    }
  }
  return creditBalance(admin, accountId);
}

async function applyCredit(admin: Admin, account: Record<string, any>, kind: string, delta: number, dedupeKey: string, jobId?: string | null, expiresAt?: string | null): Promise<number> {
  const { data, error } = await admin.rpc("apply_credit_transaction", {
    p_account_id: account.id, p_user_id: account.user_id, p_workspace_id: account.workspace_id ?? null,
    p_kind: kind, p_delta: delta, p_dedupe_key: dedupeKey, p_job_id: jobId ?? null, p_expires_at: expiresAt ?? null,
  });
  if (error) throw new BillingError(`Credit ledger rejected the transaction (${String((error as any).message ?? "unknown").slice(0, 120)}).`, 409);
  return intValue(data);
}

// ---------------------------------------------------------------------------
// Subscriptions + quota sync
// ---------------------------------------------------------------------------

async function fetchSubscription(admin: Admin, userId: string, workspaceId: string | null, workspaceSubscription: boolean): Promise<Record<string, any> | null> {
  let query = admin.from("subscriptions").select("*");
  query = workspaceSubscription ? query.eq("workspace_id", workspaceId as string) : query.eq("user_id", userId).is("workspace_id", null);
  const { data, error } = await query.maybeSingle();
  if (error) {
    if (isBillingMigrationPendingError(error)) return null;
    throw new BillingError("Could not load subscription.", 503);
  }
  return data ?? null;
}

async function ensureFreeSubscription(admin: Admin, userId: string): Promise<Record<string, any> | null> {
  const existing = await fetchSubscription(admin, userId, null, false);
  if (existing) return existing;
  const plan = await loadPlan(admin, "free");
  if (!plan) return null;
  const profile = await loadProfile(admin, userId);
  const now = new Date();
  const { data: inserted, error } = await admin.from("subscriptions").insert({
    user_id: userId, workspace_id: null, plan_key: "free", status: "active", interval: "monthly",
    provider: "manual", current_period_start: now.toISOString(),
    current_period_end: periodEnd(now, "monthly").toISOString(),
    quota_offset_minutes: Math.max(0, intValue(profile?.used_minutes)),
    grace_days: intValue(plan.grace_days, 0), source: "free_lazy",
  }).select("*").single();
  if (error) {
    if (isBillingMigrationPendingError(error)) return null;
    return fetchSubscription(admin, userId, null, false);
  }
  return inserted;
}

/** Advance/expire a subscription whose period has ended. Returns the current row. */
export async function applyPeriodTransitions(admin: Admin, sub: Record<string, any>): Promise<Record<string, any>> {
  const now = new Date();
  const periodEndDate = new Date(sub.current_period_end);
  if (Number.isNaN(periodEndDate.getTime()) || now.getTime() < periodEndDate.getTime()) return sub;
  const ownerId: string = sub.user_id;
  const profile = ownerId ? await loadProfile(admin, ownerId) : null;
  const usedMinutes = Math.max(0, intValue(profile?.used_minutes));
  const graceEnd = periodEndDate.getTime() + intValue(sub.grace_days) * 86_400_000;
  const withinPastDueGrace = sub.status === "past_due" && now.getTime() < graceEnd;

  if (sub.source === "free_lazy" && (sub.status === "active" || sub.status === "trialing")) {
    let start = periodEndDate;
    let end = periodEnd(start, (sub.interval === "annual" ? "annual" : "monthly") as BillingInterval);
    let guard = 0;
    while (end.getTime() <= now.getTime() && guard < 36) { start = end; end = periodEnd(start, (sub.interval === "annual" ? "annual" : "monthly") as BillingInterval); guard += 1; }
    const { data, error } = await admin.from("subscriptions").update({
      status: "active", current_period_start: start.toISOString(), current_period_end: end.toISOString(),
      quota_offset_minutes: usedMinutes, pending_plan_key: null, cancel_at_period_end: false, updated_at: now.toISOString(),
    }).eq("id", sub.id).select("*").maybeSingle();
    if (!error && data) return data;
    return sub;
  }
  if (withinPastDueGrace) return sub;

  // Paid/manual period ended without a verified renewal: expire to Free on the
  // same row (data/projects preserved; active jobs are never terminated here).
  const freePlan = await loadPlan(admin, "free");
  let start = periodEndDate;
  let end = periodEnd(start, "monthly");
  let guard = 0;
  while (end.getTime() <= now.getTime() && guard < 36) { start = end; end = periodEnd(start, "monthly"); guard += 1; }
  const { data, error } = await admin.from("subscriptions").update({
    plan_key: "free", status: "active", interval: "monthly", provider: "manual", source: "free_lazy",
    current_period_start: start.toISOString(), current_period_end: end.toISOString(),
    quota_offset_minutes: usedMinutes, pending_plan_key: null, cancel_at_period_end: false,
    grace_days: freePlan ? intValue(freePlan.grace_days, 0) : 0, updated_at: now.toISOString(),
  }).eq("id", sub.id).select("*").maybeSingle();
  if (!error && data) {
    await auditBilling(admin, { actorKind: "system", userId: ownerId, workspaceId: sub.workspace_id ?? null, action: "subscription.expired", targetType: "subscription", targetId: String(sub.id), payload: { previous_plan: sub.plan_key } });
    await emitBilling(admin, { userId: ownerId, workspaceId: sub.workspace_id ?? null, type: "subscription.expired", resourceId: String(sub.id), status: "expired", dedupeKey: `subscription-expired:${sub.id}:${sub.current_period_end}`, payload: { previous_plan: sub.plan_key, plan_key: "free" } }).catch(() => undefined);
    return data;
  }
  return sub;
}

async function syncQuotaForSubscription(admin: Admin, sub: Record<string, any>, plan: Record<string, any>, creditBalanceMinutes: number): Promise<void> {
  const ownerId: string | null = sub.user_id;
  if (!ownerId) return;
  const monthly = entitlementNumber(plan.entitlements ?? {}, "monthly_processing_minutes");
  const quota = quotaSyncValue(intValue(sub.quota_offset_minutes), monthly, creditBalanceMinutes);
  const profilePlan = profilePlanFor(String(plan.key));
  const profile = await loadProfile(admin, ownerId);
  if (!profile) return;
  if (intValue(profile.usage_quota_minutes) === quota && profile.plan === profilePlan) return;
  await admin.from("profiles").update({ usage_quota_minutes: quota, plan: profilePlan }).eq("id", ownerId);
}

export type EntitlementContext = {
  subscription: Record<string, any>;
  plan: Record<string, any>;
  entitled: boolean;
  isWorkspaceSubscription: boolean;
  billingOwnerId: string;
  creditBalanceMinutes: number;
  creditAccountId: string | null;
  monthlyMinutes: number | null;
  entitlements: Record<string, any>;
  periodStart: string;
  periodEnd: string;
};

/**
 * Resolve effective entitlements. Workspace subscription wins for workspace
 * operations; otherwise the personal subscription (lazily Free). Returns null
 * only when billing tables are not installed (legacy fallback).
 */
export async function resolveEntitlement(admin: Admin, input: { userId: string; workspaceId?: string | null }): Promise<EntitlementContext | null> {
  try {
    let sub: Record<string, any> | null = null;
    let isWorkspaceSubscription = false;
    if (input.workspaceId) {
      sub = await fetchSubscription(admin, input.userId, input.workspaceId, true);
      if (sub) isWorkspaceSubscription = true;
    }
    if (!sub) sub = await ensureFreeSubscription(admin, input.userId);
    if (!sub) return null;
    sub = await applyPeriodTransitions(admin, sub);
    // Apply a scheduled downgrade once its period has rolled (transition above
    // already advanced Free/manually-managed periods; paid downgrades are
    // applied here when pending and period changed hand in hand with payment
    // renewal is out of scope — keep pending until manual/free rollover).
    const plan = await loadPlan(admin, String(sub.plan_key));
    if (!plan) return null;
    const billingOwnerId = isWorkspaceSubscription ? String(sub.user_id ?? input.userId) : input.userId;
    const account = await ensureCreditAccount(admin, billingOwnerId, isWorkspaceSubscription ? input.workspaceId ?? null : null);
    let balance = 0;
    if (account) balance = await expireCreditsForAccount(admin, String(account.id), billingOwnerId, isWorkspaceSubscription ? input.workspaceId ?? null : null);
    await syncQuotaForSubscription(admin, sub, plan, balance);
    const entitlements = (plan.entitlements ?? {}) as Record<string, any>;
    return {
      subscription: sub, plan, entitled: isEntitled({ status: String(sub.status), periodEndIso: sub.current_period_end, graceDays: intValue(sub.grace_days, intValue(plan.grace_days, 3)) }),
      isWorkspaceSubscription, billingOwnerId, creditBalanceMinutes: balance,
      creditAccountId: account ? String(account.id) : null,
      monthlyMinutes: entitlementNumber(entitlements, "monthly_processing_minutes"),
      entitlements, periodStart: sub.current_period_start, periodEnd: sub.current_period_end,
    };
  } catch (error) {
    if (isBillingMigrationPendingError(error)) return null;
    throw error;
  }
}

export async function assertWorkspaceBillingRole(admin: Admin, workspaceId: string, userId: string): Promise<void> {
  const membership = await getMembership(admin, workspaceId, userId);
  if (!membership) throw new BillingError("You are not a member of this workspace.", 403);
  if (membership.role !== "owner" && membership.role !== "admin") {
    throw new BillingError("Only workspace owners and admins can manage workspace billing.", 403);
  }
}

export async function assertCanSubmitJob(admin: Admin, input: { userId: string; workspaceId?: string | null }): Promise<EntitlementContext | null> {
  const ctx = await resolveEntitlement(admin, input);
  if (!ctx) return null; // legacy profile quota still enforced by RPC
  if (!ctx.entitled) throw new BillingError("Your subscription is not currently entitled to processing. Renew or choose a plan to continue.", 402);
  const concurrent = entitlementNumber(ctx.entitlements, "concurrent_jobs");
  if (concurrent !== null && concurrent >= 0) {
    const { count } = await admin.from("jobs").select("id", { count: "exact", head: true })
      .eq("user_id", input.userId).in("status", ["queued", "processing"]);
    if ((count ?? 0) >= concurrent) {
      throw new BillingError("Concurrent processing limit reached for your plan. Wait for a running job to finish.", 409);
    }
  }
  if (ctx.isWorkspaceSubscription && ctx.monthlyMinutes !== null) {
    const profile = await loadProfile(admin, input.userId);
    const reserved = Math.max(0, intValue(profile?.reserved_minutes));
    const { data: events } = await admin.from("usage_events").select("minutes")
      .eq("user_id", input.userId).eq("kind", "processing_consumed").gte("created_at", ctx.periodStart).limit(5000);
    const consumed = (events ?? []).reduce((s: number, r: any) => s + intValue(r.minutes), 0);
    if (consumed + reserved >= ctx.monthlyMinutes + ctx.creditBalanceMinutes) {
      throw new BillingError("Monthly processing allowance reached for this workspace subscription.", 402);
    }
  }
  return ctx;
}

export async function apiMonthlyCapState(admin: Admin, input: { userId: string; workspaceId?: string | null }): Promise<{ allowed: boolean; limit: number | null; used: number; periodStart: string | null }> {
  try {
    const ctx = await resolveEntitlement(admin, input);
    if (!ctx) return { allowed: true, limit: null, used: 0, periodStart: null };
    const limit = entitlementNumber(ctx.entitlements, "api_requests_per_month");
    let query = admin.from("developer_api_usage").select("id", { count: "exact", head: true }).gte("created_at", ctx.periodStart);
    query = input.workspaceId ? query.eq("workspace_id", input.workspaceId) : query.eq("user_id", input.userId);
    const { count, error } = await query;
    if (error) return { allowed: true, limit, used: 0, periodStart: ctx.periodStart };
    const used = count ?? 0;
    return { allowed: limit === null || used < limit, limit, used, periodStart: ctx.periodStart };
  } catch (error) {
    console.error("Billing API monthly cap check failed; falling back to per-minute limits:", error);
    return { allowed: true, limit: null, used: 0, periodStart: null };
  }
}

export async function assertWebhookCap(admin: Admin, input: { userId: string; workspaceId?: string | null }): Promise<void> {
  const ctx = await resolveEntitlement(admin, input);
  if (!ctx) return;
  const limit = entitlementNumber(ctx.entitlements, "webhook_endpoints");
  if (limit === null) return;
  let query = admin.from("webhook_endpoints").select("id", { count: "exact", head: true }).is("disabled_at", null);
  query = input.workspaceId ? query.eq("workspace_id", input.workspaceId) : query.eq("user_id", input.userId).is("workspace_id", null);
  const { count } = await query;
  if ((count ?? 0) >= limit) throw new BillingError("Webhook endpoint limit reached for your plan.", 402);
}

export async function assertProjectCap(admin: Admin, input: { userId: string; workspaceId?: string | null }): Promise<void> {
  const ctx = await resolveEntitlement(admin, input);
  if (!ctx) return;
  const limit = entitlementNumber(ctx.entitlements, "max_projects");
  if (limit === null) return;
  let query = admin.from("projects").select("id", { count: "exact", head: true });
  query = input.workspaceId ? query.eq("workspace_id", input.workspaceId) : query.eq("user_id", input.userId);
  const { count } = await query;
  if ((count ?? 0) >= limit) throw new BillingError("Project limit reached for your plan.", 402);
}

export async function assertSeatCap(admin: Admin, workspaceId: string): Promise<void> {
  // Seat caps read the workspace subscription directly (no personal fallback
  // is appropriate for a workspace-scoped limit).
  const { data: sub, error } = await admin.from("subscriptions").select("*").eq("workspace_id", workspaceId).maybeSingle();
  if (error) {
    if (isBillingMigrationPendingError(error)) return;
    throw new BillingError("Could not verify workspace seat entitlement.", 503);
  }
  if (!sub) return; // no workspace plan installed -> legacy behaviour
  await applyPeriodTransitions(admin, sub).catch(() => undefined);
  const refreshed = await admin.from("subscriptions").select("*").eq("workspace_id", workspaceId).maybeSingle();
  const current = refreshed.data ?? sub;
  const plan = await loadPlan(admin, String(current.plan_key));
  if (!plan) return;
  const limit = entitlementNumber((plan.entitlements ?? {}) as Record<string, any>, "max_team_members");
  if (limit === null) return;
  const { count: members } = await admin.from("workspace_members").select("user_id", { count: "exact", head: true }).eq("workspace_id", workspaceId);
  const { count: invites } = await admin.from("workspace_invites").select("id", { count: "exact", head: true }).eq("workspace_id", workspaceId).eq("status", "pending");
  if ((members ?? 0) + (invites ?? 0) >= limit) {
    throw new BillingError("Team seat limit reached for this workspace plan.", 402);
  }
}

// ---------------------------------------------------------------------------
// Usage metering
// ---------------------------------------------------------------------------

export async function recordUsageEvent(admin: Admin, input: {
  userId: string; workspaceId?: string | null; subscriptionId?: string | null; jobId?: string | null;
  kind: string; minutes?: number; seconds?: number | null; dedupeKey: string;
  periodStart?: string | null; periodEnd?: string | null;
}): Promise<boolean> {
  try {
    const { data, error } = await admin.from("usage_events").upsert({
      user_id: input.userId, workspace_id: input.workspaceId ?? null, subscription_id: input.subscriptionId ?? null,
      job_id: input.jobId ?? null, kind: input.kind, minutes: Math.max(0, Math.trunc(input.minutes ?? 0)),
      seconds: input.seconds ?? null, dedupe_key: input.dedupeKey.slice(0, 300),
      period_start: input.periodStart ?? null, period_end: input.periodEnd ?? null,
    }, { onConflict: "dedupe_key", ignoreDuplicates: true }).select("id").maybeSingle();
    if (error) {
      if (!isBillingMigrationPendingError(error)) console.error("Usage metering insert failed:", error.message);
      return false;
    }
    return Boolean(data?.id);
  } catch {
    return false;
  }
}

async function periodConsumedMinutes(admin: Admin, userId: string, periodStart: string): Promise<number> {
  const { data } = await admin.from("usage_events").select("minutes")
    .eq("user_id", userId).eq("kind", "processing_consumed").gte("created_at", periodStart).limit(10000);
  return (data ?? []).reduce((s: number, r: any) => s + intValue(r.minutes), 0);
}

/**
 * Meter a settled job (call AFTER settle_clipforge_job_quota succeeds).
 * Completed jobs consume credits FIFO; failed jobs release (billable zero).
 * Never throws into the settlement path — metering is ledgered separately.
 */
export async function meterJobSettlement(admin: Admin, input: {
  userId: string; workspaceId?: string | null; jobId: string; completed: boolean; sourceDurationSeconds?: number | null;
}): Promise<void> {
  try {
    const ctx = await resolveEntitlement(admin, { userId: input.userId, workspaceId: input.workspaceId ?? null });
    const minutes = input.completed && typeof input.sourceDurationSeconds === "number" && input.sourceDurationSeconds > 0
      ? Math.ceil(input.sourceDurationSeconds / 60) : 0;
    const inserted = await recordUsageEvent(admin, {
      userId: input.userId, workspaceId: input.workspaceId ?? null,
      subscriptionId: ctx?.subscription?.id ?? null, jobId: input.jobId,
      kind: input.completed ? "processing_consumed" : "processing_released",
      minutes, seconds: input.sourceDurationSeconds ?? null,
      dedupeKey: `settle:${input.jobId}`, periodStart: ctx?.periodStart ?? null, periodEnd: ctx?.periodEnd ?? null,
    });
    if (!inserted) return;
    if (input.completed && minutes > 0 && ctx?.creditAccountId && ctx.creditBalanceMinutes > 0) {
      const account = await ensureCreditAccount(admin, ctx.billingOwnerId, ctx.isWorkspaceSubscription ? input.workspaceId ?? null : null);
      if (account) {
        const spend = Math.min(minutes, ctx.creditBalanceMinutes);
        try {
          await applyCredit(admin, account, "consume", -spend, `credit-consume:${input.jobId}`, input.jobId);
          const refreshed = await resolveEntitlement(admin, { userId: input.userId, workspaceId: input.workspaceId ?? null });
          if (refreshed) await syncQuotaForSubscription(admin, refreshed.subscription, refreshed.plan, refreshed.creditBalanceMinutes);
        } catch (error) {
          console.error("Credit consumption for settled job failed:", error);
        }
      }
    }
    if (input.completed && ctx && ctx.monthlyMinutes !== null && usageThresholdReached(await periodConsumedMinutes(admin, input.userId, ctx.periodStart), ctx.monthlyMinutes, 80)) {
      await emitBilling(admin, {
        userId: ctx.billingOwnerId, workspaceId: ctx.isWorkspaceSubscription ? input.workspaceId ?? null : null,
        type: "usage.threshold_reached", resourceId: String(ctx.subscription.id), status: "threshold_reached",
        dedupeKey: `usage-threshold:${ctx.subscription.id}:${ctx.periodStart}:80`,
        payload: { threshold_percent: 80, plan_key: ctx.plan.key, monthly_processing_minutes: ctx.monthlyMinutes },
      }).catch(() => undefined);
    }
  } catch (error) {
    console.error("Job settlement metering failed (settlement itself already durable):", error);
  }
}

export async function meterJobSettlementBestEffort(input: {
  userId: string; workspaceId?: string | null; jobId: string; completed: boolean; sourceDurationSeconds?: number | null;
}): Promise<void> {
  try {
    const admin = createAdminClient();
    await meterJobSettlement(admin, input);
  } catch { /* metering never breaks settlement callers */ }
}

// ---------------------------------------------------------------------------
// Checkout / activation
// ---------------------------------------------------------------------------

function priceForInterval(plan: Record<string, any>, interval: BillingInterval): number | null {
  const value = interval === "annual" ? plan.price_annual_minor : plan.price_monthly_minor;
  return typeof value === "number" && Number.isInteger(value) && value >= 0 ? value : null;
}

export async function createCheckout(admin: Admin, input: {
  userId: string; email: string; workspaceId?: string | null; planKey: string; interval?: BillingInterval; callbackUrl: string;
}): Promise<{ authorizationUrl: string; reference: string; transactionId: string; provider: BillingProviderName }> {
  const provider = getBillingProvider();
  if (!provider) throw new BillingError("Paid checkout is not configured. Set BILLING_PROVIDER and provider credentials on the server.", 503);
  if (!input.email || !/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(input.email)) throw new BillingError("A valid account email is required for checkout.", 400);
  const plan = await loadPlan(admin, input.planKey);
  if (!plan || !plan.is_active) throw new BillingError("Unknown or inactive plan.", 404);
  const interval: BillingInterval = input.interval === "annual" ? "annual" : "monthly";
  const amount = priceForInterval(plan, interval);
  if (amount === null) throw new BillingError("Pricing is not configured for this plan yet (admin must set integer minor-unit prices).", 503);
  const currency = String(plan.currency ?? "NGN").toUpperCase();
  if (!/^[A-Z]{3}$/.test(currency)) throw new BillingError("Plan currency is invalid.", 503);
  const isTopup = plan.kind === "topup";
  if (isTopup && !(intValue(plan.credits_minutes) > 0)) throw new BillingError("Top-up plan has no credit amount configured.", 503);
  const now = new Date();
  const reference = `cf_${randomUUID().replace(/-/g, "")}`;
  const existingSub = input.workspaceId
    ? await fetchSubscription(admin, input.userId, input.workspaceId, true)
    : await fetchSubscription(admin, input.userId, null, false);
  const { data: tx, error } = await admin.from("payment_transactions").insert({
    user_id: input.userId, workspace_id: input.workspaceId ?? null,
    subscription_id: existingSub?.id ?? null, plan_key: plan.key,
    kind: isTopup ? "topup" : "subscription", provider: provider.name, provider_reference: reference,
    amount_minor: amount, currency, status: "pending",
    period_start: isTopup ? null : now.toISOString(),
    period_end: isTopup ? null : periodEnd(now, interval).toISOString(),
    credits_minutes_granted: isTopup ? intValue(plan.credits_minutes) : null,
  }).select("*").single();
  if (error || !tx) {
    if (isBillingMigrationPendingError(error)) throw new BillingError("Billing tables are not installed yet. Apply supabase/migrations/billing_phase13.sql.", 503);
    throw new BillingError("Could not create the payment transaction.", 503);
  }
  try {
    const initialized = await provider.initialize({
      email: input.email, amountMinor: amount, currency, reference, callbackUrl: input.callbackUrl,
      metadata: { user_id: input.userId, workspace_id: input.workspaceId ?? null, plan_key: plan.key, kind: isTopup ? "topup" : "subscription", interval, transaction_id: tx.id },
    });
    return { authorizationUrl: initialized.authorizationUrl, reference, transactionId: String(tx.id), provider: provider.name };
  } catch (error) {
    await admin.from("payment_transactions").update({ status: "failed", provider_status: "checkout_init_failed" }).eq("id", tx.id);
    if (error instanceof BillingError) throw error;
    const status = (error as { status?: number })?.status ?? 502;
    throw new BillingError(error instanceof Error ? error.message : "Payment provider checkout failed.", status);
  }
}

async function createInvoice(admin: Admin, tx: Record<string, any>): Promise<void> {
  const number = `INV-${String(tx.id).replace(/-/g, "").slice(0, 12).toUpperCase()}`;
  await admin.from("billing_invoices").upsert({
    number, user_id: tx.user_id, workspace_id: tx.workspace_id ?? null, subscription_id: tx.subscription_id ?? null,
    transaction_id: tx.id, amount_minor: intValue(tx.amount_minor), currency: tx.currency, status: "paid",
    period_start: tx.period_start ?? null, period_end: tx.period_end ?? null, paid_at: new Date().toISOString(),
  }, { onConflict: "number", ignoreDuplicates: true });
}

async function activateSubscriptionPayment(admin: Admin, tx: Record<string, any>, plan: Record<string, any>, providerName: string): Promise<Record<string, any>> {
  const now = new Date();
  const interval: BillingInterval = tx.period_start && tx.period_end && (new Date(tx.period_end).getTime() - new Date(tx.period_start).getTime()) > 31 * 86_400_000 ? "annual" : "monthly";
  const workspaceId: string | null = tx.workspace_id ?? null;
  const ownerId: string = tx.user_id;
  let sub = workspaceId
    ? await fetchSubscription(admin, ownerId, workspaceId, true)
    : await fetchSubscription(admin, ownerId, null, false);
  const existingSub = sub;
  const isRenewal = Boolean(existingSub && String(existingSub.plan_key) === String(plan.key) && new Date(existingSub.current_period_end).getTime() > now.getTime());
  const periodStart = isRenewal && existingSub ? new Date(existingSub.current_period_end) : now;
  const periodEndDate = periodEnd(periodStart, interval);
  const profile = await loadProfile(admin, ownerId);
  const payload: Record<string, unknown> = {
    user_id: ownerId, workspace_id: workspaceId, plan_key: plan.key, status: "active", interval,
    provider: providerName, current_period_start: periodStart.toISOString(), current_period_end: periodEndDate.toISOString(),
    cancel_at_period_end: false, pending_plan_key: null,
    quota_offset_minutes: isRenewal && existingSub ? intValue(existingSub.quota_offset_minutes) : Math.max(0, intValue(profile?.used_minutes)),
    grace_days: intValue(plan.grace_days, 3), source: "checkout", updated_at: now.toISOString(),
  };
  if (sub) {
    const { data, error } = await admin.from("subscriptions").update(payload).eq("id", sub.id).select("*").single();
    if (error || !data) throw new BillingError("Could not activate subscription.", 503);
    sub = data;
  } else {
    const { data, error } = await admin.from("subscriptions").insert(payload).select("*").single();
    if (error || !data) throw new BillingError("Could not create subscription.", 503);
    sub = data;
  }
  const activeSub = sub as Record<string, any>;
  await admin.from("payment_transactions").update({ subscription_id: activeSub.id, period_start: periodStart.toISOString(), period_end: periodEndDate.toISOString() }).eq("id", tx.id);
  const account = await ensureCreditAccount(admin, ownerId, workspaceId);
  const balance = account ? await expireCreditsForAccount(admin, String(account.id), ownerId, workspaceId) : 0;
  await syncQuotaForSubscription(admin, activeSub, plan, balance);
  return activeSub;
}

/**
 * Verify a provider transaction server-side and activate idempotently.
 * Browser redirects/claims are never trusted: amount, currency and reference
 * must match our pending transaction row exactly.
 */
export async function verifyAndActivate(admin: Admin, input: {
  providerName: BillingProviderName; reference: string; actorId?: string | null; actorKind?: string;
}): Promise<{ transaction: Record<string, any>; subscription: Record<string, any> | null; alreadyApplied: boolean }> {
  const provider = getBillingProviderByName(input.providerName);
  if (!provider) throw new BillingError("Payment provider is not configured on the server.", 503);
  const { data: tx, error } = await admin.from("payment_transactions")
    .select("*").eq("provider", input.providerName).eq("provider_reference", input.reference).maybeSingle();
  if (error) {
    if (isBillingMigrationPendingError(error)) throw new BillingError("Billing tables are not installed yet.", 503);
    throw new BillingError("Could not load the payment transaction.", 503);
  }
  if (!tx) throw new BillingError("Payment transaction not found for this reference.", 404);
  if (tx.status === "succeeded" || tx.status === "refunded" || tx.status === "partially_refunded") {
    const subscription = tx.subscription_id
      ? (await admin.from("subscriptions").select("*").eq("id", tx.subscription_id).maybeSingle()).data
      : null;
    return { transaction: tx, subscription, alreadyApplied: true };
  }
  const verified = await provider.verifyTransaction(input.reference);
  if (verified.reference !== input.reference) {
    await auditBilling(admin, { actorId: input.actorId ?? null, actorKind: input.actorKind ?? "system", userId: tx.user_id, workspaceId: tx.workspace_id, action: "payment.reference_mismatch", targetType: "payment_transaction", targetId: String(tx.id), payload: { expected: input.reference } });
    throw new BillingError("Provider reference mismatch; refusing activation.", 400);
  }
  if (verified.status !== "succeeded") {
    await admin.from("payment_transactions").update({ status: verified.status === "failed" ? "failed" : tx.status, provider_status: verified.status }).eq("id", tx.id);
    await emitBilling(admin, { userId: tx.user_id, workspaceId: tx.workspace_id, type: "payment.failed", resourceId: String(tx.id), status: verified.status, dedupeKey: `payment-failed:${tx.id}:${verified.status}`, payload: { plan_key: tx.plan_key, provider: tx.provider } }).catch(() => undefined);
    return { transaction: { ...tx, status: verified.status === "failed" ? "failed" : "pending" }, subscription: null, alreadyApplied: false };
  }
  if (verified.amountMinor !== intValue(tx.amount_minor) || verified.currency !== String(tx.currency).toUpperCase()) {
    await auditBilling(admin, { actorId: input.actorId ?? null, actorKind: input.actorKind ?? "provider", userId: tx.user_id, workspaceId: tx.workspace_id, action: "payment.amount_mismatch", targetType: "payment_transaction", targetId: String(tx.id), payload: { expected_amount: tx.amount_minor, expected_currency: tx.currency, reported_amount: verified.amountMinor, reported_currency: verified.currency } });
    throw new BillingError("Provider amount/currency does not match our transaction record; refusing activation.", 400);
  }

  // Guarded pending -> succeeded transition (idempotent under replay/races).
  const { data: claimed, error: claimError } = await admin.from("payment_transactions")
    .update({ status: "succeeded", provider_status: "succeeded", updated_at: new Date().toISOString() })
    .eq("id", tx.id).eq("status", "pending").select("*").maybeSingle();
  if (claimError) throw new BillingError("Could not record the verified payment.", 503);
  if (!claimed) {
    const { data: fresh } = await admin.from("payment_transactions").select("*").eq("id", tx.id).maybeSingle();
    return { transaction: fresh ?? tx, subscription: null, alreadyApplied: true };
  }

  const plan = await loadPlan(admin, String(claimed.plan_key));
  if (!plan) throw new BillingError("Plan no longer exists; payment verified but activation needs operator review.", 503);
  let subscription: Record<string, any> | null = null;
  if (claimed.kind === "topup") {
    const account = await ensureCreditAccount(admin, String(claimed.user_id), claimed.workspace_id ?? null);
    if (!account) throw new BillingError("Credit account unavailable.", 503);
    const expires = addMonths(new Date(), Math.max(1, intValue(plan.credit_expiry_months, 12))).toISOString();
    await applyCredit(admin, account, "grant", intValue(claimed.credits_minutes_granted), `credit-grant:${claimed.id}`, null, expires);
    const ctx = await resolveEntitlement(admin, { userId: String(claimed.user_id), workspaceId: claimed.workspace_id ?? null });
    if (ctx) await syncQuotaForSubscription(admin, ctx.subscription, ctx.plan, ctx.creditBalanceMinutes);
  } else {
    subscription = await activateSubscriptionPayment(admin, claimed, plan, input.providerName);
  }
  await createInvoice(admin, { ...claimed, subscription_id: subscription?.id ?? claimed.subscription_id });
  await auditBilling(admin, { actorId: input.actorId ?? null, actorKind: input.actorKind ?? "provider", userId: claimed.user_id, workspaceId: claimed.workspace_id, action: "payment.succeeded", targetType: "payment_transaction", targetId: String(claimed.id), payload: { amount_minor: claimed.amount_minor, currency: claimed.currency, plan_key: claimed.plan_key, kind: claimed.kind } });
  const billingOwner = subscription ? String(subscription.user_id ?? claimed.user_id) : String(claimed.user_id);
  await emitBilling(admin, { userId: billingOwner, workspaceId: claimed.workspace_id, type: "payment.succeeded", resourceId: String(claimed.id), status: "succeeded", dedupeKey: `payment-succeeded:${claimed.id}`, payload: { amount_minor: claimed.amount_minor, currency: claimed.currency, plan_key: claimed.plan_key, kind: claimed.kind } }).catch(() => undefined);
  await emitBilling(admin, { userId: billingOwner, workspaceId: claimed.workspace_id, type: "invoice.created", resourceId: String(claimed.id), status: "paid", dedupeKey: `invoice-created:${claimed.id}`, payload: { plan_key: claimed.plan_key } }).catch(() => undefined);
  if (subscription) {
    await emitBilling(admin, { userId: billingOwner, workspaceId: claimed.workspace_id, type: "subscription.created", resourceId: String(subscription.id), status: "active", dedupeKey: `subscription-created:${claimed.id}`, payload: { plan_key: plan.key, interval: subscription.interval } }).catch(() => undefined);
  }
  await emitBilling(admin, { userId: billingOwner, workspaceId: claimed.workspace_id, type: "entitlement.updated", resourceId: String(claimed.id), status: "active", dedupeKey: `entitlement-updated:${claimed.id}`, payload: { plan_key: claimed.plan_key, kind: claimed.kind } }).catch(() => undefined);
  const { data: freshTx } = await admin.from("payment_transactions").select("*").eq("id", claimed.id).maybeSingle();
  return { transaction: freshTx ?? claimed, subscription, alreadyApplied: false };
}

export async function cancelSubscription(admin: Admin, input: { userId: string; workspaceId?: string | null; actorId: string }): Promise<Record<string, any>> {
  if (input.workspaceId) await assertWorkspaceBillingRole(admin, input.workspaceId, input.actorId);
  const sub = input.workspaceId
    ? await fetchSubscription(admin, input.actorId, input.workspaceId, true)
    : await fetchSubscription(admin, input.userId, null, false);
  if (!sub) throw new BillingError("No active subscription found.", 404);
  const { data, error } = await admin.from("subscriptions")
    .update({ status: "canceled", cancel_at_period_end: true, pending_plan_key: null, updated_at: new Date().toISOString() })
    .eq("id", sub.id).select("*").single();
  if (error || !data) throw new BillingError("Could not cancel subscription.", 503);
  await auditBilling(admin, { actorId: input.actorId, actorKind: "user", userId: sub.user_id, workspaceId: input.workspaceId ?? null, action: "subscription.canceled", targetType: "subscription", targetId: String(sub.id), payload: { plan_key: sub.plan_key, current_period_end: sub.current_period_end } });
  await emitBilling(admin, { userId: String(sub.user_id ?? input.userId), workspaceId: input.workspaceId ?? null, type: "subscription.canceled", resourceId: String(sub.id), status: "canceled", dedupeKey: `subscription-canceled:${sub.id}:${sub.current_period_end}`, payload: { plan_key: sub.plan_key, effective_at: sub.current_period_end } }).catch(() => undefined);
  return data;
}

export async function scheduleDowngrade(admin: Admin, input: { userId: string; workspaceId?: string | null; actorId: string; targetPlanKey: string }): Promise<Record<string, any>> {
  if (input.workspaceId) await assertWorkspaceBillingRole(admin, input.workspaceId, input.actorId);
  const target = await loadPlan(admin, input.targetPlanKey);
  if (!target || target.kind !== "subscription") throw new BillingError("Target plan is not an active subscription plan.", 400);
  const sub = input.workspaceId
    ? await fetchSubscription(admin, input.actorId, input.workspaceId, true)
    : await fetchSubscription(admin, input.userId, null, false);
  if (!sub) throw new BillingError("No active subscription found.", 404);
  if (String(sub.plan_key) === input.targetPlanKey) throw new BillingError("You are already on this plan.", 400);
  const { data, error } = await admin.from("subscriptions")
    .update({ pending_plan_key: input.targetPlanKey, updated_at: new Date().toISOString() })
    .eq("id", sub.id).select("*").single();
  if (error || !data) throw new BillingError("Could not schedule the downgrade.", 503);
  await auditBilling(admin, { actorId: input.actorId, actorKind: "user", userId: sub.user_id, workspaceId: input.workspaceId ?? null, action: "subscription.downgrade_scheduled", targetType: "subscription", targetId: String(sub.id), payload: { from: sub.plan_key, to: input.targetPlanKey, effective_at: sub.current_period_end } });
  await emitBilling(admin, { userId: String(sub.user_id ?? input.userId), workspaceId: input.workspaceId ?? null, type: "subscription.updated", resourceId: String(sub.id), status: String(sub.status), dedupeKey: `subscription-downgrade:${sub.id}:${input.targetPlanKey}:${sub.current_period_end}`, payload: { pending_plan_key: input.targetPlanKey, effective_at: sub.current_period_end } }).catch(() => undefined);
  return data;
}

/** Authorized alternative to verified payment (admin comp/custom agreement). Audited. */
export async function manualGrant(admin: Admin, input: {
  actorId: string; userId: string; workspaceId?: string | null; planKey: string; interval?: BillingInterval;
}): Promise<Record<string, any>> {
  const plan = await loadPlan(admin, input.planKey);
  if (!plan || plan.kind !== "subscription") throw new BillingError("Plan is not an active subscription plan.", 400);
  const now = new Date();
  const interval: BillingInterval = input.interval === "annual" ? "annual" : "monthly";
  const profile = await loadProfile(admin, input.userId);
  const payload: Record<string, unknown> = {
    user_id: input.userId, workspace_id: input.workspaceId ?? null, plan_key: plan.key, status: "active", interval,
    provider: "manual", current_period_start: now.toISOString(), current_period_end: periodEnd(now, interval).toISOString(),
    cancel_at_period_end: false, pending_plan_key: null,
    quota_offset_minutes: Math.max(0, intValue(profile?.used_minutes)),
    grace_days: intValue(plan.grace_days, 3), source: "manual_grant", updated_at: now.toISOString(),
  };
  let sub = input.workspaceId
    ? await fetchSubscription(admin, input.userId, input.workspaceId, true)
    : await fetchSubscription(admin, input.userId, null, false);
  if (sub) {
    const { data, error } = await admin.from("subscriptions").update(payload).eq("id", sub.id).select("*").single();
    if (error || !data) throw new BillingError("Could not apply the manual grant.", 503);
    sub = data;
  } else {
    const { data, error } = await admin.from("subscriptions").insert(payload).select("*").single();
    if (error || !data) throw new BillingError("Could not apply the manual grant.", 503);
    sub = data;
  }
  const activeSub = sub as Record<string, any>;
  const account = await ensureCreditAccount(admin, input.userId, input.workspaceId ?? null);
  const balance = account ? await expireCreditsForAccount(admin, String(account.id), input.userId, input.workspaceId ?? null) : 0;
  await syncQuotaForSubscription(admin, activeSub, plan, balance);
  await auditBilling(admin, { actorId: input.actorId, actorKind: "admin", userId: input.userId, workspaceId: input.workspaceId ?? null, action: "subscription.manual_grant", targetType: "subscription", targetId: String(activeSub.id), payload: { plan_key: plan.key, interval } });
  await emitBilling(admin, { userId: input.userId, workspaceId: input.workspaceId ?? null, type: "entitlement.updated", resourceId: String(activeSub.id), status: "active", dedupeKey: `manual-grant:${activeSub.id}:${now.toISOString()}`, payload: { plan_key: plan.key, source: "manual_grant" } }).catch(() => undefined);
  return activeSub;
}

export async function refundTransaction(admin: Admin, input: { actorId: string; transactionId: string; reason?: string }): Promise<Record<string, any>> {
  const { data: tx, error } = await admin.from("payment_transactions").select("*").eq("id", input.transactionId).maybeSingle();
  if (error || !tx) throw new BillingError("Payment transaction not found.", 404);
  if (!["succeeded", "partially_refunded"].includes(String(tx.status))) throw new BillingError("Only succeeded transactions can be refunded.", 409);
  const provider = getBillingProviderByName(String(tx.provider));
  if (!provider) throw new BillingError("Payment provider is not configured on the server.", 503);
  const refunded = await provider.refund({ reference: String(tx.provider_reference), amountMinor: intValue(tx.amount_minor), currency: String(tx.currency), reason: input.reason });
  const { data: refundRow, error: refundError } = await admin.from("billing_refunds").insert({
    transaction_id: tx.id, provider: tx.provider, provider_refund_id: refunded.providerRefundId,
    amount_minor: intValue(tx.amount_minor), currency: tx.currency, status: "succeeded", reason: (input.reason ?? "").slice(0, 300) || null,
  }).select("*").single();
  if (refundError || !refundRow) throw new BillingError("Refund was initiated with the provider but could not be recorded; reconcile before retrying.", 503);
  await admin.from("payment_transactions").update({ status: "refunded", provider_status: "refunded", updated_at: new Date().toISOString() }).eq("id", tx.id);
  if (tx.kind === "subscription" && tx.subscription_id) {
    await admin.from("subscriptions").update({ status: "canceled", cancel_at_period_end: true, updated_at: new Date().toISOString() }).eq("id", tx.subscription_id);
  }
  if (tx.kind === "topup" && intValue(tx.credits_minutes_granted) > 0) {
    try {
      const account = await ensureCreditAccount(admin, String(tx.user_id), tx.workspace_id ?? null);
      if (account) {
        await applyCredit(admin, account, "refund_reversal", -intValue(tx.credits_minutes_granted), `credit-refund:${tx.id}`);
        const ctx = await resolveEntitlement(admin, { userId: String(tx.user_id), workspaceId: tx.workspace_id ?? null });
        if (ctx) await syncQuotaForSubscription(admin, ctx.subscription, ctx.plan, ctx.creditBalanceMinutes);
      }
    } catch (error) {
      await auditBilling(admin, { actorId: input.actorId, actorKind: "admin", userId: tx.user_id, workspaceId: tx.workspace_id, action: "credits.refund_reversal_failed", targetType: "payment_transaction", targetId: String(tx.id), payload: { error: String((error as Error)?.message ?? error).slice(0, 160) } });
    }
  }
  await auditBilling(admin, { actorId: input.actorId, actorKind: "admin", userId: tx.user_id, workspaceId: tx.workspace_id, action: "payment.refunded", targetType: "payment_transaction", targetId: String(tx.id), payload: { amount_minor: tx.amount_minor, currency: tx.currency, provider_refund_id: refunded.providerRefundId } });
  await emitBilling(admin, { userId: String(tx.user_id), workspaceId: tx.workspace_id, type: "subscription.updated", resourceId: String(tx.id), status: "refunded", dedupeKey: `payment-refunded:${tx.id}`, payload: { plan_key: tx.plan_key, kind: tx.kind } }).catch(() => undefined);
  return refundRow;
}

export async function processProviderWebhook(admin: Admin, providerName: BillingProviderName, rawBody: string, headers: Headers): Promise<{ duplicate: boolean; eventType: string }> {
  const provider = getBillingProviderByName(providerName);
  if (!provider) throw new BillingError("Payment provider is not configured on the server.", 503);
  if (!(await provider.verifyWebhook(rawBody, headers))) throw new BillingError("Webhook signature verification failed.", 401);
  let payload: unknown = null;
  try { payload = JSON.parse(rawBody); } catch { throw new BillingError("Webhook body must be valid JSON.", 400); }
  const normalized = provider.parseWebhook(payload, rawBody);
  if (!normalized) throw new BillingError("Unrecognized webhook payload.", 400);
  const { data: inserted, error } = await admin.from("billing_webhook_events").upsert({
    provider: providerName, provider_event_id: normalized.providerEventId.slice(0, 300),
    event_type: normalized.eventType.slice(0, 120), payload: (payload ?? {}) as Record<string, unknown>,
  }, { onConflict: "provider,provider_event_id", ignoreDuplicates: true }).select("id").maybeSingle();
  if (error) throw new BillingError("Could not record the webhook event.", 503);
  if (!inserted?.id) return { duplicate: true, eventType: normalized.eventType };
  const relevant = providerName === "paystack" ? normalized.eventType === "charge.success" : ["charge.completed", "charge.success"].includes(normalized.eventType);
  if (relevant && normalized.reference) {
    await verifyAndActivate(admin, { providerName, reference: normalized.reference, actorKind: "provider" });
  }
  await admin.from("billing_webhook_events").update({ processed_at: new Date().toISOString() })
    .eq("provider", providerName).eq("provider_event_id", normalized.providerEventId.slice(0, 300));
  return { duplicate: false, eventType: normalized.eventType };
}

export async function processBillingCron(admin: Admin): Promise<{ subscriptionsProcessed: number; creditAccountsProcessed: number; errors: number }> {
  let errors = 0;
  const { data: subs, error } = await admin.from("subscriptions").select("*").order("current_period_end", { ascending: true }).limit(500);
  if (error) throw new BillingError("Could not load subscriptions for billing cron.", 503);
  let subscriptionsProcessed = 0;
  for (const sub of subs ?? []) {
    try {
      const updated = await applyPeriodTransitions(admin, sub as Record<string, any>);
      const plan = await loadPlan(admin, String(updated.plan_key));
      if (plan && updated.user_id) {
        const account = await ensureCreditAccount(admin, String(updated.user_id), updated.workspace_id ?? null);
        const balance = account ? await expireCreditsForAccount(admin, String(account.id), String(updated.user_id), updated.workspace_id ?? null) : 0;
        await syncQuotaForSubscription(admin, updated, plan, balance);
      }
      subscriptionsProcessed += 1;
    } catch (errorInner) { errors += 1; console.error("Billing cron subscription failed:", errorInner); }
  }
  let creditAccountsProcessed = 0;
  const { data: accounts } = await admin.from("credit_accounts").select("*").limit(500);
  for (const account of accounts ?? []) {
    try {
      await expireCreditsForAccount(admin, String((account as any).id), String((account as any).user_id), (account as any).workspace_id ?? null);
      creditAccountsProcessed += 1;
    } catch { errors += 1; }
  }
  return { subscriptionsProcessed, creditAccountsProcessed, errors };
}

export async function buildBillingOverview(admin: Admin, input: { userId: string; workspaceId?: string | null }) {
  const plans = await listPlans(admin);
  const ctx = await resolveEntitlement(admin, input).catch(() => null);
  const profile = await loadProfile(admin, input.userId);
  const provider = getBillingProvider();
  const providerConfigured = Boolean(provider);
  let invoices: Record<string, any>[] = [];
  let transactions: Record<string, any>[] = [];
  let creditTransactions: Record<string, any>[] = [];
  if (ctx) {
    let invQuery = admin.from("billing_invoices").select("*").order("created_at", { ascending: false }).limit(20);
    let txQuery = admin.from("payment_transactions").select("*").order("created_at", { ascending: false }).limit(20);
    if (ctx.isWorkspaceSubscription) {
      invQuery = invQuery.eq("workspace_id", input.workspaceId as string);
      txQuery = txQuery.eq("workspace_id", input.workspaceId as string);
    } else {
      invQuery = invQuery.eq("user_id", input.userId);
      txQuery = txQuery.eq("user_id", input.userId);
    }
    invoices = ((await invQuery).data ?? []) as Record<string, any>[];
    transactions = ((await txQuery).data ?? []) as Record<string, any>[];
    if (ctx.creditAccountId) {
      const { data } = await admin.from("credit_transactions").select("*").eq("account_id", ctx.creditAccountId).order("created_at", { ascending: false }).limit(20);
      creditTransactions = (data ?? []) as Record<string, any>[];
    }
  }
  const periodUsed = ctx && profile
    ? Math.max(0, intValue(profile.used_minutes) - intValue(ctx.subscription.quota_offset_minutes))
    : 0;
  const meteredConsumed = ctx ? await periodConsumedMinutes(admin, input.userId, ctx.periodStart) : 0;
  return {
    billing_available: plans.length > 0 || Boolean(ctx),
    migration_pending: plans.length === 0 && !ctx,
    profile: profile ? { plan: profile.plan, usage_quota_minutes: profile.usage_quota_minutes, used_minutes: profile.used_minutes, reserved_minutes: profile.reserved_minutes } : null,
    subscription: ctx ? {
      id: ctx.subscription.id, plan_key: ctx.subscription.plan_key, status: ctx.subscription.status,
      interval: ctx.subscription.interval, provider: ctx.subscription.provider, source: ctx.subscription.source,
      current_period_start: ctx.periodStart, current_period_end: ctx.periodEnd,
      cancel_at_period_end: Boolean(ctx.subscription.cancel_at_period_end), pending_plan_key: ctx.subscription.pending_plan_key ?? null,
      entitled: ctx.entitled, is_workspace_subscription: ctx.isWorkspaceSubscription,
      workspace_id: ctx.subscription.workspace_id ?? null,
    } : null,
    plan: ctx ? { key: ctx.plan.key, name: ctx.plan.name, kind: ctx.plan.kind, entitlements: ctx.entitlements } : null,
    entitlements: ctx?.entitlements ?? null,
    usage: ctx ? {
      monthly_processing_minutes: ctx.monthlyMinutes,
      period_used_minutes: Math.max(periodUsed, meteredConsumed),
      metered_consumed_minutes: meteredConsumed,
      reserved_minutes: Math.max(0, intValue(profile?.reserved_minutes)),
      credit_balance_minutes: ctx.creditBalanceMinutes,
      remaining_minutes: ctx.monthlyMinutes === null ? null : Math.max(0, ctx.monthlyMinutes - Math.max(periodUsed, meteredConsumed) + ctx.creditBalanceMinutes - Math.max(0, intValue(profile?.reserved_minutes))),
      storage_mb: null, bandwidth: null,
      storage_note: "Storage and bandwidth consumption are not metered by the current worker, so they are reported as unavailable rather than estimated.",
    } : null,
    credits: { balance_minutes: ctx?.creditBalanceMinutes ?? 0, transactions: creditTransactions },
    plans: plans.map((plan) => ({
      key: plan.key, name: plan.name, kind: plan.kind, currency: plan.currency,
      price_monthly_minor: plan.price_monthly_minor ?? null, price_annual_minor: plan.price_annual_minor ?? null,
      entitlements: plan.entitlements ?? {}, features: plan.features ?? [],
      credits_minutes: plan.credits_minutes ?? null, checkout_available: providerConfigured && (priceForInterval(plan, "monthly") !== null || priceForInterval(plan, "annual") !== null),
    })),
    providers: { configured: provider ? [provider.name] : [], checkout_available: providerConfigured },
    invoices, transactions,
  };
}
