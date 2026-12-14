import "server-only";

/**
 * Phase 14 marketplace service (server-only).
 * Resources are validated JSON-data payloads stored service-role-only;
 * every payload read is entitlement-checked here. Existing Studio draft,
 * agent workflow validation, billing provider adapters and Phase 12 event
 * outbox are reused — no parallel pipelines.
 */
import { randomUUID, createHash } from "node:crypto";
import { createAdminClient } from "@/lib/supabase/admin";
import { getMembership } from "@/lib/workspaces/access";
import { emitDeveloperEvent } from "@/lib/developer/events";
import { auditBilling, isBillingMigrationPendingError, resolveEntitlement } from "@/lib/billing/service";
import { getBillingProvider, getBillingProviderByName, isBillingAdminEmail, billingAdminEmails, type BillingProviderName } from "@/lib/billing/providers";
import { payloadSha256 } from "./hash";
import {
  CATEGORY_CAPABILITIES, MARKETPLACE_APP_VERSION, RESOURCE_CATEGORIES,
  compareSemver, isCompatible, ratingDisplay, splitRevenue,
  previewSummary, validateResourcePayload, type ResourceCategory,
} from "./policy";

type Admin = ReturnType<typeof createAdminClient>;

export class MarketplaceError extends Error {
  readonly status: number;
  constructor(message: string, status = 400) { super(message); this.status = status; }
}

export function isMarketplaceMigrationPendingError(error: unknown): boolean {
  if (isBillingMigrationPendingError(error)) return true;
  if (!error || typeof error !== "object") return false;
  const record = error as { code?: unknown; message?: unknown };
  if (typeof record.code === "string" && ["42P01", "42703", "PGRST205", "PGRST204"].includes(record.code)) return true;
  return /marketplace_/i.test(String(record.message ?? "")) && /does not exist|could not find|schema cache|relation|table/i.test(String(record.message ?? ""));
}

export function isMarketplaceAdminEmail(email: string | null | undefined): boolean {
  if (!email) return false;
  const extra = (process.env.MARKETPLACE_ADMIN_EMAILS ?? "").split(",").map((e) => e.trim().toLowerCase()).filter(Boolean);
  return extra.includes(email.trim().toLowerCase()) || isBillingAdminEmail(email) || billingAdminEmails().includes(email.trim().toLowerCase());
}

export function commissionBps(): number {
  const raw = Number(process.env.MARKETPLACE_COMMISSION_BPS ?? 0);
  return Number.isFinite(raw) ? Math.min(10000, Math.max(0, Math.trunc(raw))) : 0;
}

export function maxPriceMinor(): number {
  const raw = Number(process.env.MARKETPLACE_MAX_PRICE_MINOR ?? 10_000_000);
  return Number.isFinite(raw) && raw > 0 ? Math.trunc(raw) : 10_000_000;
}

const ALL_CAPABILITIES = [...new Set(Object.values(CATEGORY_CAPABILITIES).flat())];

function intValue(v: unknown, fb = 0): number { return typeof v === "number" && Number.isFinite(v) ? Math.trunc(v) : fb; }

async function emitMarketplace(admin: Admin, input: {
  userId: string; workspaceId?: string | null; type: string; resourceId?: string; status?: string;
  payload?: Record<string, unknown>; dedupeKey: string;
}): Promise<void> {
  await emitDeveloperEvent(admin, { userId: input.userId, workspaceId: input.workspaceId ?? null, type: input.type, resourceType: "marketplace_resource", resourceId: input.resourceId ?? null, status: input.status ?? null, payload: input.payload ?? {}, dedupeKey: input.dedupeKey }).catch(() => undefined);
}

async function loadCreatorByUser(admin: Admin, userId: string): Promise<Record<string, any> | null> {
  const { data, error } = await admin.from("marketplace_creators").select("*").eq("user_id", userId).maybeSingle();
  if (error) {
    if (isMarketplaceMigrationPendingError(error)) return null;
    throw new MarketplaceError("Could not load creator profile.", 503);
  }
  return data ?? null;
}

export async function registerCreator(admin: Admin, input: { userId: string; slug: string; displayName: string; bio?: string }): Promise<Record<string, any>> {
  const slug = input.slug.trim().toLowerCase();
  if (!/^[a-z][a-z0-9-]{1,60}$/.test(slug)) throw new MarketplaceError("slug must be 2-61 chars: lowercase letters, digits, hyphens.", 400);
  const displayName = input.displayName.trim();
  if (!displayName || displayName.length > 80) throw new MarketplaceError("display_name is required (max 80).", 400);
  const existing = await loadCreatorByUser(admin, input.userId);
  if (existing) return existing;
  const { data, error } = await admin.from("marketplace_creators").insert({ user_id: input.userId, slug, display_name: displayName, bio: (input.bio ?? "").slice(0, 500) || null, kind: "user" }).select("*").single();
  if (error || !data) {
    if (isMarketplaceMigrationPendingError(error)) throw new MarketplaceError("Marketplace tables are not installed yet. Apply supabase/migrations/marketplace_phase14.sql.", 503);
    throw new MarketplaceError("Could not register creator profile (slug may already exist).", 409);
  }
  await auditBilling(admin, { actorId: input.userId, actorKind: "user", userId: input.userId, action: "marketplace.creator_registered", targetType: "marketplace_creator", targetId: String(data.id), payload: { slug } });
  return data;
}

async function latestPublishedVersion(admin: Admin, resourceId: string): Promise<Record<string, any> | null> {
  const { data } = await admin.from("marketplace_resource_versions").select("*").eq("resource_id", resourceId).eq("status", "published").order("created_at", { ascending: false }).limit(20);
  const rows = (data ?? []) as Record<string, any>[];
  rows.sort((a, b) => compareSemver(String(b.version), String(a.version)));
  return rows[0] ?? null;
}

function checkCompatibility(resource: Record<string, any>, version: Record<string, any>): void {
  const compat = (version.compatibility ?? {}) as Record<string, unknown>;
  if (!isCompatible(MARKETPLACE_APP_VERSION, compat.min_client_version)) {
    throw new MarketplaceError(`Resource version ${version.version} requires ClipForge >= ${String(compat.min_client_version)}.`, 409);
  }
  const required = Array.isArray(resource.required_capabilities) ? resource.required_capabilities : [];
  if (!required.every((c: string) => ALL_CAPABILITIES.includes(c))) {
    throw new MarketplaceError("Resource requires capabilities this ClipForge build does not provide.", 409);
  }
}

async function loadPayloadVerified(admin: Admin, version: Record<string, any>): Promise<Record<string, unknown>> {
  const { data, error } = await admin.from("marketplace_resource_payloads").select("payload").eq("version_id", version.id).maybeSingle();
  if (error || !data) throw new MarketplaceError("Resource payload is missing; installation refused.", 503);
  const payload = data.payload as Record<string, unknown>;
  if (payloadSha256(payload) !== String(version.payload_sha256)) {
    throw new MarketplaceError("Resource payload integrity check failed; installation refused.", 409);
  }
  return payload;
}

async function completedPurchase(admin: Admin, input: { userId: string; resourceId: string; workspaceId?: string | null }): Promise<Record<string, any> | null> {
  let query = admin.from("marketplace_purchases").select("*").eq("resource_id", input.resourceId).eq("status", "completed");
  query = input.workspaceId ? query.eq("workspace_id", input.workspaceId) : query.eq("user_id", input.userId);
  const { data } = await query.order("created_at", { ascending: false }).limit(1).maybeSingle();
  return data ?? null;
}

export type ResourceAccess = { allowed: boolean; basis: string };
export async function resourceAccess(admin: Admin, input: { userId: string; workspaceId?: string | null; resource: Record<string, any> }): Promise<ResourceAccess> {
  const creator = await admin.from("marketplace_creators").select("user_id").eq("id", input.resource.creator_id).maybeSingle();
  if (creator.data && String(creator.data.user_id ?? "") === input.userId) return { allowed: true, basis: "creator_owner" };
  if (input.resource.pricing_model === "free") return { allowed: true, basis: "free" };
  if (input.resource.pricing_model === "subscription_included") {
    const ent = await resolveEntitlement(admin, { userId: input.userId, workspaceId: input.workspaceId ?? null }).catch(() => null);
    if (ent && ent.entitled && String(ent.plan.key) !== "free") return { allowed: true, basis: "subscription" };
    return { allowed: false, basis: "subscription_required" };
  }
  const purchase = await completedPurchase(admin, { userId: input.userId, resourceId: String(input.resource.id), workspaceId: input.workspaceId ?? null });
  // A personal purchase also covers the buyer in personal scope.
  if (!purchase && input.workspaceId) {
    const personal = await completedPurchase(admin, { userId: input.userId, resourceId: String(input.resource.id), workspaceId: null });
    if (personal) return { allowed: true, basis: "purchase" };
  }
  return { allowed: Boolean(purchase), basis: purchase ? "purchase" : "purchase_required" };
}

async function assertWorkspaceInstallRole(admin: Admin, workspaceId: string, userId: string): Promise<void> {
  const membership = await getMembership(admin, workspaceId, userId);
  if (!membership || membership.is_external || !["owner", "admin", "editor"].includes(membership.role)) {
    throw new MarketplaceError("Only workspace owners, admins and editors can manage the workspace library.", 403);
  }
}

async function installCounts(admin: Admin): Promise<Map<string, { total: number; recent30: number }>> {
  const map = new Map<string, { total: number; recent30: number }>();
  const { data } = await admin.from("marketplace_installations").select("resource_id, created_at").limit(10000);
  const cutoff = Date.now() - 30 * 86_400_000;
  for (const row of (data ?? []) as any[]) {
    const cur = map.get(String(row.resource_id)) ?? { total: 0, recent30: 0 };
    cur.total += 1;
    if (new Date(row.created_at).getTime() >= cutoff) cur.recent30 += 1;
    map.set(String(row.resource_id), cur);
  }
  return map;
}

async function reviewAggregates(admin: Admin, resourceIds: string[]): Promise<Map<string, { count: number; sum: number }>> {
  const map = new Map<string, { count: number; sum: number }>();
  if (!resourceIds.length) return map;
  const { data } = await admin.from("marketplace_reviews").select("resource_id, rating").in("resource_id", resourceIds).eq("status", "published").limit(10000);
  for (const row of (data ?? []) as any[]) {
    const cur = map.get(String(row.resource_id)) ?? { count: 0, sum: 0 };
    cur.count += 1; cur.sum += intValue(row.rating);
    map.set(String(row.resource_id), cur);
  }
  return map;
}

function serializeResource(resource: Record<string, any>, creator: Record<string, any> | null, counts?: { total: number; recent30: number }, agg?: { count: number; sum: number }) {
  const average = agg && agg.count > 0 ? agg.sum / agg.count : null;
  const rating = ratingDisplay(agg?.count ?? 0, average);
  return {
    id: resource.id, slug: resource.slug, name: resource.name, description: resource.description,
    category: resource.category, tags: resource.tags ?? [],
    creator: creator ? { id: creator.id, slug: creator.slug, display_name: creator.display_name, kind: creator.kind, is_verified: Boolean(creator.is_verified) } : null,
    status: resource.status, pricing_model: resource.pricing_model,
    price_minor: resource.price_minor ?? null, currency: resource.currency,
    schema_version: resource.schema_version, required_capabilities: resource.required_capabilities ?? [],
    license: resource.license, featured: Boolean(resource.featured), published_at: resource.published_at,
    installations: counts?.total ?? 0, installations_30d: counts?.recent30 ?? 0,
    rating: rating.average, review_count: rating.count, rating_sufficient: rating.sufficient,
  };
}

export async function listResources(admin: Admin, filters: {
  search?: string; category?: string; tag?: string; pricing?: string; sort?: string; featuredOnly?: boolean; limit?: number; offset?: number;
}): Promise<{ resources: Record<string, unknown>[]; total: number }> {
  let query = admin.from("marketplace_resources").select("*").eq("status", "published");
  if (filters.category) {
    if (!(RESOURCE_CATEGORIES as readonly string[]).includes(filters.category)) throw new MarketplaceError("Unknown category.", 400);
    query = query.eq("category", filters.category);
  }
  if (filters.pricing) {
    if (!["free", "one_time", "subscription_included"].includes(filters.pricing)) throw new MarketplaceError("Unknown pricing filter.", 400);
    query = query.eq("pricing_model", filters.pricing);
  }
  if (filters.featuredOnly) query = query.eq("featured", true);
  if (filters.tag) query = query.contains("tags", [filters.tag]);
  if (filters.search) {
    const term = filters.search.replace(/[%_,()]/g, " ").trim();
    if (term) query = query.or(`name.ilike.%${term}%,description.ilike.%${term}%`);
  }
  const { data, error } = await query.order("published_at", { ascending: false }).limit(500);
  if (error) {
    if (isMarketplaceMigrationPendingError(error)) throw new MarketplaceError("Marketplace tables are not installed yet. Apply supabase/migrations/marketplace_phase14.sql.", 503);
    throw new MarketplaceError("Could not list marketplace resources.", 503);
  }
  const rows = (data ?? []) as Record<string, any>[];
  const counts = await installCounts(admin);
  const aggregates = await reviewAggregates(admin, rows.map((r) => String(r.id)));
  const creatorIds = [...new Set(rows.map((r) => String(r.creator_id)))];
  const { data: creators } = creatorIds.length ? await admin.from("marketplace_creators").select("*").in("id", creatorIds) : { data: [] };
  const creatorById = new Map(((creators ?? []) as any[]).map((c) => [String(c.id), c]));
  let filtered = rows;
  const sort = filters.sort ?? "featured";
  filtered.sort((a, b) => {
    if (sort === "popular") return (counts.get(String(b.id))?.total ?? 0) - (counts.get(String(a.id))?.total ?? 0);
    if (sort === "trending") return (counts.get(String(b.id))?.recent30 ?? 0) - (counts.get(String(a.id))?.recent30 ?? 0);
    if (sort === "recent") return String(b.published_at ?? "").localeCompare(String(a.published_at ?? ""));
    if (sort === "name") return String(a.name).localeCompare(String(b.name));
    // featured default: featured first, then newest
    const fa = a.featured ? 1 : 0; const fb = b.featured ? 1 : 0;
    if (fb !== fa) return fb - fa;
    return String(b.published_at ?? "").localeCompare(String(a.published_at ?? ""));
  });
  const offset = Math.max(0, filters.offset ?? 0);
  const limit = Math.min(100, Math.max(1, filters.limit ?? 50));
  const page = filtered.slice(offset, offset + limit);
  return { resources: page.map((r) => serializeResource(r, creatorById.get(String(r.creator_id)) ?? null, counts.get(String(r.id)), aggregates.get(String(r.id)))), total: filtered.length };
}

export async function getResourceDetail(admin: Admin, idOrSlug: string, input: { userId: string; workspaceId?: string | null }) {
  const isUuid = /^[0-9a-fA-F]{8}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{12}$/.test(idOrSlug);
  let query = admin.from("marketplace_resources").select("*");
  query = isUuid ? query.eq("id", idOrSlug) : query.eq("slug", idOrSlug);
  const { data: resource, error } = await query.maybeSingle();
  if (error) {
    if (isMarketplaceMigrationPendingError(error)) throw new MarketplaceError("Marketplace tables are not installed yet.", 503);
    throw new MarketplaceError("Could not load resource.", 503);
  }
  if (!resource) throw new MarketplaceError("Resource not found.", 404);
  const creator = (await admin.from("marketplace_creators").select("*").eq("id", resource.creator_id).maybeSingle()).data;
  const isOwnerCreator = creator && String(creator.user_id ?? "") === input.userId;
  if (resource.status !== "published" && !isOwnerCreator) throw new MarketplaceError("Resource not found.", 404);
  const { data: versions } = await admin.from("marketplace_resource_versions").select("*").eq("resource_id", resource.id).order("created_at", { ascending: false }).limit(50);
  const publishedVersions = ((versions ?? []) as any[]).filter((v) => v.status === "published" || isOwnerCreator);
  const access = await resourceAccess(admin, { userId: input.userId, workspaceId: input.workspaceId ?? null, resource });
  const counts = await installCounts(admin);
  const aggregates = await reviewAggregates(admin, [String(resource.id)]);
  const { data: reviews } = await admin.from("marketplace_reviews").select("id, user_id, rating, body, status, creator_response, purchase_id, created_at, updated_at").eq("resource_id", resource.id).eq("status", "published").order("created_at", { ascending: false }).limit(20);
  // Preview: full field/value summary only when entitled (or free); otherwise field-name list only, so paid payload values never leak pre-purchase.
  let preview: { lines: string[]; full: boolean } | null = null;
  const latest = await latestPublishedVersion(admin, String(resource.id));
  if (latest) {
    try {
      const payload = await loadPayloadVerified(admin, latest);
      preview = access.allowed ? { lines: previewSummary(String(resource.category), payload), full: true } : { lines: Object.keys(payload).slice(0, 12), full: false };
    } catch { preview = null; }
  }
  return {
    resource: serializeResource(resource, creator, counts.get(String(resource.id)), aggregates.get(String(resource.id))),
    access,
    versions: publishedVersions.map((v) => ({ id: v.id, version: v.version, changelog: v.changelog, compatibility: v.compatibility, status: v.status, published_at: v.published_at, payload_sha256: v.payload_sha256 })),
    reviews: (reviews ?? []) as Record<string, any>[],
    preview,
  };
}

export async function getEntitledPayload(admin: Admin, input: { userId: string; workspaceId?: string | null; resourceId: string; versionId?: string }): Promise<{ resource: Record<string, any>; version: Record<string, any>; payload: Record<string, unknown>; access: ResourceAccess }> {
  const { data: resource } = await admin.from("marketplace_resources").select("*").eq("id", input.resourceId).maybeSingle();
  if (!resource) throw new MarketplaceError("Resource not found.", 404);
  const access = await resourceAccess(admin, { userId: input.userId, workspaceId: input.workspaceId ?? null, resource });
  if (!access.allowed) throw new MarketplaceError("This resource requires purchase or an eligible subscription.", 402);
  let version: Record<string, any> | null = null;
  if (input.versionId) {
    const { data } = await admin.from("marketplace_resource_versions").select("*").eq("id", input.versionId).eq("resource_id", resource.id).maybeSingle();
    version = data ?? null;
  } else {
    version = await latestPublishedVersion(admin, resource.id);
  }
  if (!version) throw new MarketplaceError("No published version available.", 404);
  checkCompatibility(resource, version);
  const payload = await loadPayloadVerified(admin, version);
  return { resource, version, payload, access };
}

export async function installResource(admin: Admin, input: { userId: string; workspaceId?: string | null; resourceId: string; versionId?: string }) {
  const { data: resource } = await admin.from("marketplace_resources").select("*").eq("id", input.resourceId).maybeSingle();
  if (!resource || resource.status !== "published") throw new MarketplaceError("Resource not found or not published.", 404);
  if (input.workspaceId) await assertWorkspaceInstallRole(admin, input.workspaceId, input.userId);
  const access = await resourceAccess(admin, { userId: input.userId, workspaceId: input.workspaceId ?? null, resource });
  if (!access.allowed) throw new MarketplaceError("Purchase or an eligible subscription is required before installing this resource.", 402);
  let version: Record<string, any> | null = null;
  if (input.versionId) {
    const { data } = await admin.from("marketplace_resource_versions").select("*").eq("id", input.versionId).eq("resource_id", resource.id).eq("status", "published").maybeSingle();
    version = data ?? null;
  } else version = await latestPublishedVersion(admin, resource.id);
  if (!version) throw new MarketplaceError("No published version available.", 404);
  checkCompatibility(resource, version);
  await loadPayloadVerified(admin, version);
  let scopeQuery = admin.from("marketplace_installations").select("*").eq("resource_id", resource.id).eq("status", "active");
  scopeQuery = input.workspaceId ? scopeQuery.eq("workspace_id", input.workspaceId) : scopeQuery.eq("user_id", input.userId).is("workspace_id", null);
  const { data: existing } = await scopeQuery.maybeSingle();
  if (existing) {
    if (String(existing.version_id) === String(version.id)) return { installation: existing, already_installed: true };
    const { data: updated, error } = await admin.from("marketplace_installations").update({ version_id: version.id, updated_at: new Date().toISOString() }).eq("id", existing.id).select("*").single();
    if (error || !updated) throw new MarketplaceError("Could not update installation.", 503);
    await auditBilling(admin, { actorId: input.userId, actorKind: "user", userId: input.userId, workspaceId: input.workspaceId ?? null, action: "marketplace.installed.version_changed", targetType: "marketplace_installation", targetId: String(updated.id), payload: { resource_id: resource.id, version: version.version } });
    return { installation: updated, already_installed: false };
  }
  const { data: inserted, error } = await admin.from("marketplace_installations").insert({ resource_id: resource.id, version_id: version.id, user_id: input.userId, workspace_id: input.workspaceId ?? null }).select("*").single();
  if (error || !inserted) throw new MarketplaceError("Could not install resource.", 503);
  await auditBilling(admin, { actorId: input.userId, actorKind: "user", userId: input.userId, workspaceId: input.workspaceId ?? null, action: "marketplace.installed", targetType: "marketplace_installation", targetId: String(inserted.id), payload: { resource_id: resource.id, version: version.version, basis: access.basis } });
  return { installation: inserted, already_installed: false };
}

async function loadInstallationForAction(admin: Admin, input: { userId: string; installationId: string }) {
  const { data: installation } = await admin.from("marketplace_installations").select("*").eq("id", input.installationId).maybeSingle();
  if (!installation) throw new MarketplaceError("Installation not found.", 404);
  const isInstaller = String(installation.user_id) === input.userId;
  if (!isInstaller && installation.workspace_id) {
    const membership = await getMembership(admin, String(installation.workspace_id), input.userId);
    if (!membership || !["owner", "admin"].includes(membership.role)) throw new MarketplaceError("You cannot manage this workspace installation.", 403);
  } else if (!isInstaller) {
    throw new MarketplaceError("You cannot manage another user's installation.", 403);
  }
  return installation;
}

export async function manageInstallation(admin: Admin, input: { userId: string; installationId: string; action: "uninstall" | "update" | "rollback"; versionId?: string }) {
  const installation = await loadInstallationForAction(admin, input);
  if (input.action === "uninstall") {
    const { data, error } = await admin.from("marketplace_installations").update({ status: "uninstalled", updated_at: new Date().toISOString() }).eq("id", installation.id).select("*").single();
    if (error || !data) throw new MarketplaceError("Could not uninstall resource.", 503);
    await auditBilling(admin, { actorId: input.userId, actorKind: "user", userId: installation.user_id, workspaceId: installation.workspace_id, action: "marketplace.uninstalled", targetType: "marketplace_installation", targetId: String(data.id), payload: { resource_id: installation.resource_id } });
    return data;
  }
  const { data: resource } = await admin.from("marketplace_resources").select("*").eq("id", installation.resource_id).maybeSingle();
  if (!resource) throw new MarketplaceError("Resource not found.", 404);
  let target: Record<string, any> | null = null;
  if (input.action === "update") target = await latestPublishedVersion(admin, resource.id);
  else if (input.versionId) {
    const { data } = await admin.from("marketplace_resource_versions").select("*").eq("id", input.versionId).eq("resource_id", resource.id).eq("status", "published").maybeSingle();
    target = data ?? null;
  }
  if (!target) throw new MarketplaceError("Target published version not found.", 404);
  checkCompatibility(resource, target);
  const access = await resourceAccess(admin, { userId: String(installation.user_id), workspaceId: installation.workspace_id ?? null, resource });
  // Workspace installs keep access via the workspace purchase/subscription;
  // fall back to the acting user's access when the installer left.
  const allowed = access.allowed || (await resourceAccess(admin, { userId: input.userId, workspaceId: installation.workspace_id ?? null, resource })).allowed;
  if (!allowed) throw new MarketplaceError("Purchase or an eligible subscription is required for this version.", 402);
  await loadPayloadVerified(admin, target);
  const { data, error } = await admin.from("marketplace_installations").update({ version_id: target.id, status: "active", updated_at: new Date().toISOString() }).eq("id", installation.id).select("*").single();
  if (error || !data) throw new MarketplaceError("Could not update installation.", 503);
  await auditBilling(admin, { actorId: input.userId, actorKind: "user", userId: installation.user_id, workspaceId: installation.workspace_id, action: `marketplace.installation.${input.action}`, targetType: "marketplace_installation", targetId: String(data.id), payload: { resource_id: resource.id, version: target.version } });
  return data;
}

export async function listInstallations(admin: Admin, input: { userId: string; workspaceId?: string | null }) {
  let query = admin.from("marketplace_installations").select("*").eq("status", "active").order("updated_at", { ascending: false });
  if (input.workspaceId) {
    await assertWorkspaceInstallRole(admin, input.workspaceId, input.userId).catch(() => undefined);
    const membership = await getMembership(admin, input.workspaceId, input.userId);
    if (!membership) throw new MarketplaceError("You are not a member of this workspace.", 403);
    query = query.eq("workspace_id", input.workspaceId);
  } else query = query.eq("user_id", input.userId).is("workspace_id", null);
  const { data: installations, error } = await query.limit(200);
  if (error) {
    if (isMarketplaceMigrationPendingError(error)) throw new MarketplaceError("Marketplace tables are not installed yet.", 503);
    throw new MarketplaceError("Could not list installations.", 503);
  }
  const rows = (installations ?? []) as Record<string, any>[];
  const resourceIds = [...new Set(rows.map((r) => String(r.resource_id)))];
  const { data: resources } = resourceIds.length ? await admin.from("marketplace_resources").select("*").in("id", resourceIds) : { data: [] };
  const byId = new Map(((resources ?? []) as any[]).map((r) => [String(r.id), r]));
  const out = [];
  for (const inst of rows) {
    const resource = byId.get(String(inst.resource_id));
    const latest = resource ? await latestPublishedVersion(admin, String(resource.id)) : null;
    const current = (await admin.from("marketplace_resource_versions").select("version").eq("id", inst.version_id).maybeSingle()).data;
    out.push({
      installation_id: inst.id, resource_id: inst.resource_id, version_id: inst.version_id,
      installed_version: current?.version ?? null, latest_version: latest?.version ?? null,
      update_available: Boolean(latest && current && compareSemver(String(latest.version), String(current.version)) > 0),
      resource: resource ? { slug: resource.slug, name: resource.name, category: resource.category, pricing_model: resource.pricing_model, status: resource.status } : null,
      workspace_id: inst.workspace_id ?? null, updated_at: inst.updated_at,
    });
  }
  return out;
}

export async function getInstalledPayloads(admin: Admin, input: { userId: string; workspaceId?: string | null; categories?: string[] }) {
  const installations: Record<string, any>[] = [];
  const personal = await listInstallations(admin, { userId: input.userId, workspaceId: null }).catch(() => [] as any[]);
  for (const row of personal as any[]) installations.push({ installation_id: row.installation_id, resource_id: row.resource_id, version_id: row.version_id, workspace_id: null });
  if (input.workspaceId) {
    const ws = await listInstallations(admin, { userId: input.userId, workspaceId: input.workspaceId }).catch(() => [] as any[]);
    for (const row of ws as any[]) installations.push({ installation_id: row.installation_id, resource_id: row.resource_id, version_id: row.version_id, workspace_id: input.workspaceId });
  } else {
    // Include workspace libraries the user belongs to (editor+ enforced in listInstallations per workspace query is skipped here;
    // membership is re-checked below per workspace).
    const { data: memberships } = await admin.from("workspace_members").select("workspace_id, role, is_external").eq("user_id", input.userId).limit(50);
    for (const m of (memberships ?? []) as any[]) {
      if (m.is_external || !["owner", "admin", "editor"].includes(String(m.role))) continue;
      const ws = await listInstallations(admin, { userId: input.userId, workspaceId: String(m.workspace_id) }).catch(() => [] as any[]);
      for (const row of ws as any[]) installations.push({ installation_id: row.installation_id, resource_id: row.resource_id, version_id: row.version_id, workspace_id: String(m.workspace_id) });
    }
  }
  const out: Record<string, unknown>[] = [];
  for (const inst of installations) {
    const { data: resource } = await admin.from("marketplace_resources").select("id, slug, name, category").eq("id", inst.resource_id).maybeSingle();
    if (!resource) continue;
    if (input.categories && !input.categories.includes(String(resource.category))) continue;
    const { data: version } = await admin.from("marketplace_resource_versions").select("*").eq("id", inst.version_id).maybeSingle();
    if (!version) continue;
    try {
      const payload = await loadPayloadVerified(admin, version);
      out.push({ installation_id: inst.installation_id, resource_id: resource.id, slug: resource.slug, name: resource.name, category: resource.category, version: version.version, version_id: version.id, workspace_id: inst.workspace_id, payload });
    } catch { /* integrity failures are excluded, never served */ }
  }
  return out;
}

// ---------------------------------------------------------------------------
// Reviews
// ---------------------------------------------------------------------------

export async function upsertReview(admin: Admin, input: { userId: string; resourceId: string; rating: number; body?: string }) {
  if (!Number.isInteger(input.rating) || input.rating < 1 || input.rating > 5) throw new MarketplaceError("rating must be an integer between 1 and 5.", 400);
  const body = (input.body ?? "").slice(0, 1000);
  const { data: resource } = await admin.from("marketplace_resources").select("id, status").eq("id", input.resourceId).maybeSingle();
  if (!resource || resource.status !== "published") throw new MarketplaceError("Resource not found or not published.", 404);
  const purchase = await completedPurchase(admin, { userId: input.userId, resourceId: input.resourceId });
  const { data: installation } = await admin.from("marketplace_installations").select("id").eq("resource_id", input.resourceId).eq("user_id", input.userId).eq("status", "active").maybeSingle();
  if (!purchase && !installation) throw new MarketplaceError("You can only review a resource you have installed or purchased.", 403);
  const { data: existing } = await admin.from("marketplace_reviews").select("*").eq("resource_id", input.resourceId).eq("user_id", input.userId).maybeSingle();
  let review: Record<string, any>;
  if (existing) {
    const { data, error } = await admin.from("marketplace_reviews").update({ rating: input.rating, body: body || null, purchase_id: purchase?.id ?? existing.purchase_id ?? null, updated_at: new Date().toISOString() }).eq("id", existing.id).select("*").single();
    if (error || !data) throw new MarketplaceError("Could not update review.", 503);
    review = data;
  } else {
    const { data, error } = await admin.from("marketplace_reviews").insert({ resource_id: input.resourceId, user_id: input.userId, purchase_id: purchase?.id ?? null, rating: input.rating, body: body || null }).select("*").single();
    if (error || !data) throw new MarketplaceError("Could not create review.", 503);
    review = data;
  }
  await emitMarketplace(admin, { userId: input.userId, type: "marketplace.review.created", resourceId: input.resourceId, status: "published", dedupeKey: `marketplace-review:${review.id}:${review.updated_at}`, payload: { rating: input.rating, verified_purchase: Boolean(purchase) } });
  return { review, verified_purchase: Boolean(purchase) };
}

export async function respondToReview(admin: Admin, input: { userId: string; reviewId: string; response: string }) {
  const text = input.response.trim();
  if (!text || text.length > 1000) throw new MarketplaceError("response is required (max 1000 characters).", 400);
  const { data: review } = await admin.from("marketplace_reviews").select("*").eq("id", input.reviewId).maybeSingle();
  if (!review) throw new MarketplaceError("Review not found.", 404);
  const { data: resourceRow } = await admin.from("marketplace_resources").select("creator_id").eq("id", review.resource_id).maybeSingle();
  const creatorId = resourceRow?.creator_id ?? null;
  const creator = creatorId ? (await admin.from("marketplace_creators").select("user_id").eq("id", creatorId).maybeSingle()).data : null;
  if (!creator || String(creator.user_id ?? "") !== input.userId) throw new MarketplaceError("Only the resource creator can respond to reviews.", 403);
  const { data, error } = await admin.from("marketplace_reviews").update({ creator_response: text, updated_at: new Date().toISOString() }).eq("id", input.reviewId).select("*").single();
  if (error || !data) throw new MarketplaceError("Could not save creator response.", 503);
  return data;
}

export async function reportReview(admin: Admin, input: { userId: string; reviewId: string }) {
  const { data, error } = await admin.from("marketplace_reviews").update({ status: "reported", updated_at: new Date().toISOString() })
    .eq("id", input.reviewId).eq("status", "published").select("*").maybeSingle();
  if (error) throw new MarketplaceError("Could not report review.", 503);
  if (!data) throw new MarketplaceError("Review not found or not reportable.", 404);
  await auditBilling(admin, { actorId: input.userId, actorKind: "user", userId: input.userId, action: "marketplace.review_reported", targetType: "marketplace_review", targetId: input.reviewId, payload: {} });
  return data;
}

// ---------------------------------------------------------------------------
// Creator submissions + moderation
// ---------------------------------------------------------------------------

export async function submitResource(admin: Admin, input: {
  userId: string; slug: string; name: string; description: string; category: string; tags?: string[];
  pricingModel: string; priceMinor?: number | null; currency?: string; license: string; attestation: boolean;
}) {
  const creator = await loadCreatorByUser(admin, input.userId);
  if (!creator) throw new MarketplaceError("Register a creator profile before submitting resources.", 403);
  if (!/^[a-z][a-z0-9-]{1,80}$/.test(input.slug)) throw new MarketplaceError("slug must be lowercase letters, digits and hyphens (2-81 chars).", 400);
  if (!(RESOURCE_CATEGORIES as readonly string[]).includes(input.category)) throw new MarketplaceError("Unknown category.", 400);
  if (!input.attestation) throw new MarketplaceError("You must attest that you own or hold distribution rights for this resource.", 400);
  if (!input.license?.trim() || input.license.length > 300) throw new MarketplaceError("license statement is required (max 300 characters).", 400);
  if (!["free", "one_time", "subscription_included"].includes(input.pricingModel)) throw new MarketplaceError("Invalid pricing_model.", 400);
  let priceMinor: number | null = null;
  if (input.pricingModel === "one_time") {
    if (!Number.isInteger(input.priceMinor) || (input.priceMinor as number) <= 0 || (input.priceMinor as number) > maxPriceMinor()) {
      throw new MarketplaceError(`price_minor must be a positive integer no greater than the platform limit (${maxPriceMinor()}).`, 400);
    }
    priceMinor = input.priceMinor as number;
  }
  const { data, error } = await admin.from("marketplace_resources").insert({
    slug: input.slug.trim(), name: input.name.trim(), description: (input.description ?? "").slice(0, 2000),
    category: input.category, tags: (input.tags ?? []).map((t) => String(t).slice(0, 40)).slice(0, 20),
    creator_id: creator.id, status: "draft", pricing_model: input.pricingModel, price_minor: priceMinor,
    currency: (input.currency ?? "NGN").toUpperCase(), required_capabilities: CATEGORY_CAPABILITIES[input.category] ?? [],
    license: input.license.trim(),
  }).select("*").single();
  if (error || !data) throw new MarketplaceError("Could not submit resource (slug may already exist).", 409);
  await admin.from("marketplace_moderation_records").insert({ resource_id: data.id, actor_id: input.userId, action: "submitted", reason: "Creator attested distribution rights." });
  await auditBilling(admin, { actorId: input.userId, actorKind: "user", userId: input.userId, action: "marketplace.resource_submitted", targetType: "marketplace_resource", targetId: String(data.id), payload: { slug: data.slug, category: data.category } });
  return data;
}

export async function submitVersion(admin: Admin, input: { userId: string; resourceId: string; version: string; payload: unknown; changelog?: string }) {
  const { data: resource } = await admin.from("marketplace_resources").select("*").eq("id", input.resourceId).maybeSingle();
  if (!resource) throw new MarketplaceError("Resource not found.", 404);
  const creator = (await admin.from("marketplace_creators").select("*").eq("id", resource.creator_id).maybeSingle()).data;
  if (!creator || String(creator.user_id ?? "") !== input.userId) throw new MarketplaceError("Only the resource creator can submit versions.", 403);
  if (!/^\d+\.\d+\.\d+$/.test(input.version)) throw new MarketplaceError("version must be semantic (major.minor.patch).", 400);
  const validation = validateResourcePayload(String(resource.category), input.payload);
  if (!validation.ok) throw new MarketplaceError(`Payload validation failed: ${validation.errors.join("; ")}`, 400);
  const payload = validation.payload;
  const { data: existing } = await admin.from("marketplace_resource_versions").select("id").eq("resource_id", resource.id).eq("version", input.version).maybeSingle();
  if (existing) throw new MarketplaceError("This version already exists for the resource.", 409);
  const compatibility = { min_client_version: MARKETPLACE_APP_VERSION, capabilities: CATEGORY_CAPABILITIES[String(resource.category)] ?? [] };
  const { data: version, error } = await admin.from("marketplace_resource_versions").insert({
    resource_id: resource.id, version: input.version, payload_sha256: payloadSha256(payload),
    changelog: (input.changelog ?? "").slice(0, 2000) || null, compatibility, status: "pending_review",
  }).select("*").single();
  if (error || !version) throw new MarketplaceError("Could not submit version.", 503);
  const { error: payloadError } = await admin.from("marketplace_resource_payloads").insert({ version_id: version.id, payload });
  if (payloadError) throw new MarketplaceError("Could not store version payload.", 503);
  if (resource.status === "draft" || resource.status === "rejected") {
    await admin.from("marketplace_resources").update({ status: "pending_review" }).eq("id", resource.id);
  }
  await admin.from("marketplace_moderation_records").insert({ resource_id: resource.id, version_id: version.id, actor_id: input.userId, action: "version_submitted" });
  await auditBilling(admin, { actorId: input.userId, actorKind: "user", userId: input.userId, action: "marketplace.version_submitted", targetType: "marketplace_resource_version", targetId: String(version.id), payload: { resource_id: resource.id, version: input.version } });
  return version;
}

export async function withdrawResource(admin: Admin, input: { userId: string; resourceId: string }) {
  const { data: resource } = await admin.from("marketplace_resources").select("*").eq("id", input.resourceId).maybeSingle();
  if (!resource) throw new MarketplaceError("Resource not found.", 404);
  const creator = (await admin.from("marketplace_creators").select("user_id").eq("id", resource.creator_id).maybeSingle()).data;
  if (!creator || String(creator.user_id ?? "") !== input.userId) throw new MarketplaceError("Only the creator can withdraw this resource.", 403);
  const { data, error } = await admin.from("marketplace_resources").update({ status: "withdrawn", updated_at: new Date().toISOString() }).eq("id", resource.id).select("*").single();
  if (error || !data) throw new MarketplaceError("Could not withdraw resource.", 503);
  await admin.from("marketplace_moderation_records").insert({ resource_id: resource.id, actor_id: input.userId, action: "withdrawn" });
  await emitMarketplace(admin, { userId: input.userId, type: "marketplace.resource.removed", resourceId: resource.id, status: "withdrawn", dedupeKey: `marketplace-removed:${resource.id}:${data.updated_at}`, payload: { slug: resource.slug } });
  return data;
}

export async function listModerationQueue(admin: Admin) {
  const { data: versions, error } = await admin.from("marketplace_resource_versions").select("*, marketplace_resources!inner(id, slug, name, category, status)").eq("status", "pending_review").order("created_at", { ascending: true }).limit(100);
  if (error) throw new MarketplaceError("Could not load moderation queue.", 503);
  const { data: reviews } = await admin.from("marketplace_reviews").select("*").eq("status", "reported").order("created_at", { ascending: false }).limit(50);
  return { pending_versions: (versions ?? []) as Record<string, any>[], reported_reviews: (reviews ?? []) as Record<string, any>[] };
}

export async function moderateVersion(admin: Admin, input: { actorId: string; versionId: string; action: "approve" | "reject"; reason?: string }) {
  const { data: version } = await admin.from("marketplace_resource_versions").select("*").eq("id", input.versionId).maybeSingle();
  if (!version || version.status !== "pending_review") throw new MarketplaceError("Pending version not found.", 404);
  const { data: resource } = await admin.from("marketplace_resources").select("*").eq("id", version.resource_id).maybeSingle();
  if (!resource) throw new MarketplaceError("Resource not found.", 404);
  const now = new Date().toISOString();
  if (input.action === "approve") {
    const { error } = await admin.from("marketplace_resource_versions").update({ status: "published", published_at: now }).eq("id", version.id);
    if (error) throw new MarketplaceError("Could not publish version.", 503);
    const firstPublish = resource.status !== "published";
    // Older published versions stay published so pinned installations keep
    // working; "latest" is computed by semver in latestPublishedVersion.
    await admin.from("marketplace_resources").update({ status: "published", published_at: firstPublish ? now : resource.published_at }).eq("id", resource.id);
    await admin.from("marketplace_moderation_records").insert({ resource_id: resource.id, version_id: version.id, actor_id: input.actorId, action: "approved", reason: (input.reason ?? "").slice(0, 500) || null });
    await auditBilling(admin, { actorId: input.actorId, actorKind: "admin", userId: resource.creator_id ? null : null, action: "marketplace.version_approved", targetType: "marketplace_resource_version", targetId: String(version.id), payload: { resource_id: resource.id, version: version.version } });
    const creator = (await admin.from("marketplace_creators").select("user_id").eq("id", resource.creator_id).maybeSingle()).data;
    if (creator?.user_id) {
      await emitMarketplace(admin, { userId: String(creator.user_id), type: firstPublish ? "marketplace.resource.published" : "marketplace.resource.updated", resourceId: resource.id, status: "published", dedupeKey: `marketplace-version-published:${version.id}`, payload: { slug: resource.slug, version: version.version } });
    }
    return { version_id: version.id, resource_id: resource.id, status: "published" };
  }
  const { error } = await admin.from("marketplace_resource_versions").update({ status: "withdrawn" }).eq("id", version.id);
  if (error) throw new MarketplaceError("Could not reject version.", 503);
  if (resource.status === "pending_review") await admin.from("marketplace_resources").update({ status: "rejected" }).eq("id", resource.id);
  await admin.from("marketplace_moderation_records").insert({ resource_id: resource.id, version_id: version.id, actor_id: input.actorId, action: "rejected", reason: (input.reason ?? "").slice(0, 500) || null });
  await auditBilling(admin, { actorId: input.actorId, actorKind: "admin", action: "marketplace.version_rejected", targetType: "marketplace_resource_version", targetId: String(version.id), payload: { resource_id: resource.id, reason: (input.reason ?? "").slice(0, 200) } });
  return { version_id: version.id, resource_id: resource.id, status: "withdrawn" };
}

export async function hideReview(admin: Admin, input: { actorId: string; reviewId: string }) {
  const { data, error } = await admin.from("marketplace_reviews").update({ status: "hidden", updated_at: new Date().toISOString() }).eq("id", input.reviewId).select("*").maybeSingle();
  if (error || !data) throw new MarketplaceError("Review not found.", 404);
  await admin.from("marketplace_moderation_records").insert({ actor_id: input.actorId, action: "review_hidden", reason: input.reviewId });
  return data;
}

export async function myCreatorResources(admin: Admin, userId: string) {
  const creator = await loadCreatorByUser(admin, userId);
  if (!creator) return { creator: null, resources: [] as Record<string, any>[], analytics: null };
  const { data: resources } = await admin.from("marketplace_resources").select("*").eq("creator_id", creator.id).order("created_at", { ascending: false });
  const rows = (resources ?? []) as Record<string, any>[];
  const counts = await installCounts(admin);
  const revenueByCurrency: Record<string, number> = {};
  let completedPurchases = 0;
  if (rows.length) {
    const { data: purchases } = await admin.from("marketplace_purchases").select("amount_minor, currency, creator_revenue_minor, status").in("resource_id", rows.map((r) => String(r.id))).eq("status", "completed");
    for (const p of (purchases ?? []) as any[]) {
      completedPurchases += 1;
      revenueByCurrency[String(p.currency)] = (revenueByCurrency[String(p.currency)] ?? 0) + intValue(p.creator_revenue_minor);
    }
  }
  return {
    creator,
    resources: rows.map((r) => ({ ...r, installations: counts.get(String(r.id))?.total ?? 0 })),
    analytics: {
      total_installations: rows.reduce((s, r) => s + (counts.get(String(r.id))?.total ?? 0), 0),
      completed_purchases: completedPurchases,
      creator_revenue_minor_by_currency: revenueByCurrency,
      payouts: "not implemented — revenue is ledgered per purchase only",
    },
  };
}

export async function listMyPurchases(admin: Admin, input: { userId: string; workspaceId?: string | null }) {
  let q = admin.from("marketplace_purchases").select("id, resource_id, version_id, workspace_id, pricing_model, amount_minor, currency, commission_bps, creator_revenue_minor, platform_revenue_minor, status, provider_status, provider, provider_reference, created_at, updated_at").eq("user_id", input.userId).order("created_at", { ascending: false }).limit(200);
  if (input.workspaceId) q = q.eq("workspace_id", input.workspaceId);
  const { data, error } = await q;
  if (error) {
    if (isMarketplaceMigrationPendingError(error)) throw new MarketplaceError("Marketplace tables are not installed yet.", 503);
    throw new MarketplaceError("Could not list purchases.", 503);
  }
  const rows = (data ?? []) as Record<string, any>[];
  const ids = [...new Set(rows.map((r) => String(r.resource_id)))];
  const { data: resources } = ids.length ? await admin.from("marketplace_resources").select("id, slug, name, category").in("id", ids) : { data: [] };
  const byId = new Map(((resources ?? []) as any[]).map((r) => [String(r.id), r]));
  return rows.map((r) => ({ ...r, resource: byId.get(String(r.resource_id)) ?? null }));
}

export async function listResourceVersions(admin: Admin, idOrSlug: string, input: { userId: string }) {
  const isUuid = /^[0-9a-fA-F]{8}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{12}$/.test(idOrSlug);
  let q = admin.from("marketplace_resources").select("id, status"); q = isUuid ? q.eq("id", idOrSlug) : q.eq("slug", idOrSlug);
  const { data: resource } = await q.maybeSingle();
  if (!resource) throw new MarketplaceError("Resource not found.", 404);
  const { data: versions } = await admin.from("marketplace_resource_versions").select("id, version, changelog, compatibility, status, published_at, payload_sha256, created_at").eq("resource_id", (resource as any).id).eq("status", "published").order("created_at", { ascending: false }).limit(100);
  if ((resource as any).status !== "published") throw new MarketplaceError("Resource not found.", 404);
  return (versions ?? []) as Record<string, any>[];
}

// ---------------------------------------------------------------------------
// Purchases (Phase 13 provider adapters, mp_ references)
// ---------------------------------------------------------------------------

export async function createMarketplaceCheckout(admin: Admin, input: {
  userId: string; email: string; workspaceId?: string | null; resourceId: string; versionId?: string; callbackUrl: string;
}) {
  const provider = getBillingProvider();
  if (!provider) throw new MarketplaceError("Paid checkout is not configured. Set BILLING_PROVIDER and provider credentials on the server.", 503);
  if (!input.email) throw new MarketplaceError("A valid account email is required for checkout.", 400);
  const { data: resource } = await admin.from("marketplace_resources").select("*").eq("id", input.resourceId).maybeSingle();
  if (!resource || resource.status !== "published") throw new MarketplaceError("Resource not found or not published.", 404);
  if (resource.pricing_model !== "one_time") throw new MarketplaceError("This resource is not sold as a one-time purchase.", 400);
  const price = intValue(resource.price_minor);
  if (price <= 0) throw new MarketplaceError("Resource price is not configured.", 503);
  if (input.workspaceId) await assertWorkspaceInstallRole(admin, input.workspaceId, input.userId);
  const existingCompleted = await completedPurchase(admin, { userId: input.userId, resourceId: resource.id, workspaceId: input.workspaceId ?? null });
  if (existingCompleted) return { already_purchased: true, purchase_id: existingCompleted.id };
  let version = await latestPublishedVersion(admin, resource.id);
  if (input.versionId) {
    const { data } = await admin.from("marketplace_resource_versions").select("*").eq("id", input.versionId).eq("resource_id", resource.id).eq("status", "published").maybeSingle();
    version = data ?? version;
  }
  if (!version) throw new MarketplaceError("No published version available.", 404);
  checkCompatibility(resource, version);
  await loadPayloadVerified(admin, version);
  const reference = `mp_${randomUUID().replace(/-/g, "")}`;
  const bps = commissionBps();
  let purchase: Record<string, any> | null = null;
  const { data: pending } = await admin.from("marketplace_purchases").select("*").eq("resource_id", resource.id).eq("status", "pending")
    .eq("user_id", input.userId)
    .order("created_at", { ascending: false }).limit(1).maybeSingle();
  if (pending && ((!input.workspaceId && !pending.workspace_id) || (input.workspaceId && String(pending.workspace_id ?? "") === input.workspaceId))) {
    const { data: updated } = await admin.from("marketplace_purchases").update({ provider: provider.name, provider_reference: reference, amount_minor: price, currency: resource.currency, commission_bps: bps, version_id: version.id }).eq("id", pending.id).select("*").single();
    purchase = updated ?? pending;
  } else {
    const { data: inserted, error } = await admin.from("marketplace_purchases").insert({
      resource_id: resource.id, version_id: version.id, user_id: input.userId, workspace_id: input.workspaceId ?? null,
      provider: provider.name, provider_reference: reference, amount_minor: price, currency: resource.currency,
      commission_bps: bps, status: "pending", dedupe_key: `purchase:${resource.id}:${input.workspaceId ?? input.userId}:${randomUUID()}`,
    }).select("*").single();
    if (error || !inserted) throw new MarketplaceError("Could not create purchase record.", 503);
    purchase = inserted;
  }
  if (!purchase) throw new MarketplaceError("Could not create purchase record.", 503);
  const purchaseRow = purchase;
  try {
    const initialized = await provider.initialize({
      email: input.email, amountMinor: price, currency: String(resource.currency).toUpperCase(), reference, callbackUrl: input.callbackUrl,
      metadata: { kind: "marketplace_purchase", purchase_id: purchaseRow.id, resource_id: resource.id, user_id: input.userId, workspace_id: input.workspaceId ?? null },
    });
    return { already_purchased: false, authorizationUrl: initialized.authorizationUrl, reference, purchaseId: String(purchaseRow.id), provider: provider.name };
  } catch (error) {
    await admin.from("marketplace_purchases").update({ status: "failed", provider_status: "checkout_init_failed" }).eq("id", purchaseRow.id);
    const status = (error as { status?: number })?.status ?? 502;
    throw new MarketplaceError(error instanceof Error ? error.message : "Payment provider checkout failed.", status);
  }
}

export async function verifyMarketplacePurchase(admin: Admin, input: { providerName: BillingProviderName; reference: string; actorId?: string | null; actorKind?: string }) {
  const provider = getBillingProviderByName(input.providerName);
  if (!provider) throw new MarketplaceError("Payment provider is not configured on the server.", 503);
  const { data: purchase, error } = await admin.from("marketplace_purchases").select("*").eq("provider", input.providerName).eq("provider_reference", input.reference).maybeSingle();
  if (error) {
    if (isMarketplaceMigrationPendingError(error)) throw new MarketplaceError("Marketplace tables are not installed yet.", 503);
    throw new MarketplaceError("Could not load purchase.", 503);
  }
  if (!purchase) throw new MarketplaceError("Purchase not found for this reference.", 404);
  if (purchase.status === "completed" || purchase.status === "refunded") return { purchase, alreadyApplied: true };
  const verified = await provider.verifyTransaction(input.reference);
  if (verified.reference !== input.reference) throw new MarketplaceError("Provider reference mismatch; refusing activation.", 400);
  if (verified.status !== "succeeded") {
    if (verified.status === "failed") {
      await admin.from("marketplace_purchases").update({ status: "failed", provider_status: "failed" }).eq("id", purchase.id);
    }
    // Non-success provider status: no entitlement granted, no refund event (not a refund).
    return { purchase: { ...purchase, status: verified.status === "failed" ? "failed" : "pending" }, alreadyApplied: false };
  }
  if (verified.amountMinor !== intValue(purchase.amount_minor) || verified.currency !== String(purchase.currency).toUpperCase()) {
    await auditBilling(admin, { actorId: input.actorId ?? null, actorKind: input.actorKind ?? "provider", userId: purchase.user_id, workspaceId: purchase.workspace_id, action: "marketplace.payment_amount_mismatch", targetType: "marketplace_purchase", targetId: String(purchase.id), payload: { expected_amount: purchase.amount_minor, expected_currency: purchase.currency, reported_amount: verified.amountMinor, reported_currency: verified.currency } });
    throw new MarketplaceError("Provider amount/currency does not match our purchase record; refusing activation.", 400);
  }
  const split = splitRevenue(intValue(purchase.amount_minor), intValue(purchase.commission_bps));
  const { data: claimed } = await admin.from("marketplace_purchases").update({
    status: "completed", provider_status: "succeeded", creator_revenue_minor: split.creatorMinor, platform_revenue_minor: split.platformMinor, updated_at: new Date().toISOString(),
  }).eq("id", purchase.id).eq("status", "pending").select("*").maybeSingle();
  if (!claimed) {
    const { data: fresh } = await admin.from("marketplace_purchases").select("*").eq("id", purchase.id).maybeSingle();
    return { purchase: fresh ?? purchase, alreadyApplied: true };
  }
  await auditBilling(admin, { actorId: input.actorId ?? null, actorKind: input.actorKind ?? "provider", userId: claimed.user_id, workspaceId: claimed.workspace_id, action: "marketplace.purchase.completed", targetType: "marketplace_purchase", targetId: String(claimed.id), payload: { amount_minor: claimed.amount_minor, currency: claimed.currency, creator_revenue_minor: split.creatorMinor, platform_revenue_minor: split.platformMinor, commission_bps: claimed.commission_bps } });
  await emitMarketplace(admin, { userId: String(claimed.user_id), workspaceId: claimed.workspace_id, type: "marketplace.purchase.completed", resourceId: String(claimed.resource_id), status: "completed", dedupeKey: `marketplace-purchase-completed:${claimed.id}`, payload: { amount_minor: claimed.amount_minor, currency: claimed.currency } });
  return { purchase: claimed, alreadyApplied: false };
}

export async function refundMarketplacePurchase(admin: Admin, input: { actorId: string; purchaseId: string; reason?: string }) {
  const { data: purchase } = await admin.from("marketplace_purchases").select("*").eq("id", input.purchaseId).maybeSingle();
  if (!purchase) throw new MarketplaceError("Purchase not found.", 404);
  if (purchase.status !== "completed") throw new MarketplaceError("Only completed purchases can be refunded.", 409);
  const provider = getBillingProviderByName(String(purchase.provider ?? ""));
  if (!provider || !purchase.provider_reference) throw new MarketplaceError("Payment provider is not configured on the server.", 503);
  await provider.refund({ reference: String(purchase.provider_reference), amountMinor: intValue(purchase.amount_minor), currency: String(purchase.currency), reason: input.reason });
  const { data: updated, error } = await admin.from("marketplace_purchases").update({ status: "refunded", provider_status: "refunded", updated_at: new Date().toISOString() }).eq("id", purchase.id).select("*").single();
  if (error || !updated) throw new MarketplaceError("Refund recorded with provider but purchase update failed; reconcile before retrying.", 503);
  let instQuery = admin.from("marketplace_installations").update({ status: "revoked", updated_at: new Date().toISOString() }).eq("resource_id", purchase.resource_id).eq("status", "active");
  instQuery = purchase.workspace_id ? instQuery.eq("workspace_id", purchase.workspace_id) : instQuery.eq("user_id", purchase.user_id).is("workspace_id", null);
  await instQuery;
  await auditBilling(admin, { actorId: input.actorId, actorKind: "admin", userId: purchase.user_id, workspaceId: purchase.workspace_id, action: "marketplace.purchase.refunded", targetType: "marketplace_purchase", targetId: String(purchase.id), payload: { amount_minor: purchase.amount_minor, currency: purchase.currency } });
  await emitMarketplace(admin, { userId: String(purchase.user_id), workspaceId: purchase.workspace_id, type: "marketplace.purchase.refunded", resourceId: String(purchase.resource_id), status: "refunded", dedupeKey: `marketplace-purchase-refunded:${purchase.id}`, payload: { amount_minor: purchase.amount_minor, currency: purchase.currency } });
  return updated;
}

export async function processMarketplaceWebhook(admin: Admin, providerName: BillingProviderName, rawBody: string, headers: Headers): Promise<{ duplicate: boolean; eventType: string; reference: string | null }> {
  const provider = getBillingProviderByName(providerName);
  if (!provider) throw new MarketplaceError("Payment provider is not configured on the server.", 503);
  if (!(await provider.verifyWebhook(rawBody, headers))) throw new MarketplaceError("Webhook signature verification failed.", 401);
  let payload: unknown = null;
  try { payload = JSON.parse(rawBody); } catch { throw new MarketplaceError("Webhook body must be valid JSON.", 400); }
  const normalized = provider.parseWebhook(payload, rawBody);
  if (!normalized) throw new MarketplaceError("Unrecognized webhook payload.", 400);
  const eventId = `mp:${normalized.providerEventId}`.slice(0, 300);
  const { data: inserted, error } = await admin.from("billing_webhook_events").upsert({
    provider: providerName, provider_event_id: eventId, event_type: normalized.eventType.slice(0, 120), payload: (payload ?? {}) as Record<string, unknown>,
  }, { onConflict: "provider,provider_event_id", ignoreDuplicates: true }).select("id").maybeSingle();
  if (error) throw new MarketplaceError("Could not record the webhook event.", 503);
  if (!inserted?.id) return { duplicate: true, eventType: normalized.eventType, reference: normalized.reference };
  const relevant = providerName === "paystack" ? normalized.eventType === "charge.success" : ["charge.completed", "charge.success"].includes(normalized.eventType);
  if (relevant && normalized.reference?.startsWith("mp_")) {
    await verifyMarketplacePurchase(admin, { providerName, reference: normalized.reference, actorKind: "provider" });
  }
  await admin.from("billing_webhook_events").update({ processed_at: new Date().toISOString() }).eq("provider", providerName).eq("provider_event_id", eventId);
  return { duplicate: false, eventType: normalized.eventType, reference: normalized.reference };
}
