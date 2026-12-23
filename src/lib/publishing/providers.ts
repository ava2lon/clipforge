import "server-only";

/**
 * Official-API provider clients for Phase 5 publishing.
 *
 * Every client fails closed with `ProviderNotConfiguredError` when its
 * OAuth app credentials are absent — capability flags in the UI come from
 * this same registry, so the UI can never offer a publish action the
 * server cannot perform. All HTTP goes through an injectable `fetch`
 * (default: global fetch) so tests exercise the real request/response
 * handling without network access. Production paths never use mocks.
 */
import type {
  PerformanceSnapshotInput,
  ProviderCapabilities,
  PublishingProvider,
} from "./types";
import { createAdminClient } from "@/lib/supabase/admin";

const PUBLISHING_MEDIA_BUCKET = "generated-clips";

/** Upload clip bytes to private storage and return a short-lived signed delivery URL. */
export async function signPublishingMedia(userId: string, jobId: string, fileName: string, video: Buffer): Promise<string> {
  const admin = createAdminClient();
  const path = `publishing/${userId}/${jobId}/${encodeURIComponent(fileName)}`;
  const { error: uploadError } = await admin.storage.from(PUBLISHING_MEDIA_BUCKET).upload(path, video, {
    contentType: "video/mp4",
    cacheControl: "private, max-age=900",
    upsert: true,
  });
  if (uploadError) throw new Error(`Could not stage media for delivery: ${uploadError.message}`);
  const { data: signed, error: signError } = await admin.storage.from(PUBLISHING_MEDIA_BUCKET).createSignedUrl(path, 900, {
    download: fileName,
  });
  if (signError || !signed?.signedUrl) throw new Error("Could not create a short-lived delivery URL for the rendered clip.");
  return signed.signedUrl;
}

export async function removePublishingMedia(userId: string, jobId: string, fileName: string): Promise<void> {
  try {
    const admin = createAdminClient();
    await admin.storage.from(PUBLISHING_MEDIA_BUCKET).remove([`publishing/${userId}/${jobId}/${encodeURIComponent(fileName)}`]);
  } catch {
    // Best-effort cleanup of temporary delivery artifacts.
  }
}

export class ProviderNotConfiguredError extends Error {
  readonly category = "provider_not_configured" as const;
  constructor(provider: PublishingProvider) {
    super(`${provider} publishing is not configured on this deployment (missing OAuth app credentials).`);
    this.name = "ProviderNotConfiguredError";
  }
}

export class ProviderCapabilityError extends Error {
  readonly category = "permanent" as const;
  constructor(message: string) {
    super(message);
    this.name = "ProviderCapabilityError";
  }
}

export class ProviderApiError extends Error {
  readonly category: "rate_limited" | "provider_error" | "needs_reauth";
  readonly status: number;
  constructor(message: string, status: number, category: "rate_limited" | "provider_error" | "needs_reauth") {
    super(message);
    this.name = "ProviderApiError";
    this.status = status;
    this.category = category;
  }
}

export interface ProviderTokens {
  accessToken: string;
  refreshToken: string | null;
  expiresAt: string | null; // ISO string
  scopes: string[];
}

export interface PublishVideoInput {
  accessToken: string;
  /** Uploaded video bytes (YouTube/TikTok/resumable uploads). */
  video?: Buffer;
  /** Short-lived publicly reachable media URL (Meta file_url uploads). */
  videoUrl?: string;
  title: string;
  description: string;
  hashtags: string[];
  /** Privacy at upload time; YouTube supports private-by-default, TikTok creator settings. */
  privacyStatus?: "private" | "public";
}

export interface PublishingProviderClient {
  capabilities(): ProviderCapabilities;
  authorizationUrl(state: string, redirectUri: string): string;
  exchangeCode(code: string, redirectUri: string): Promise<ProviderTokens & { providerUserId: string; username: string | null }>;
  refreshAccessToken(refreshToken: string): Promise<ProviderTokens>;
  revokeToken?(accessToken: string): Promise<void>;
  publishVideo(input: PublishVideoInput): Promise<{ providerPostId: string }>;
  fetchInsights(accessToken: string, providerPostId: string): Promise<PerformanceSnapshotInput[]>;
}

type FetchLike = (input: string, init?: RequestInit) => Promise<Response>;

function requireVideoBuffer(input: PublishVideoInput, provider: "youtube" | "tiktok"): Buffer {
  if (!input.video || !Buffer.isBuffer(input.video) || input.video.byteLength === 0) {
    throw new ProviderCapabilityError(`${provider} publishing requires non-empty video bytes.`);
  }
  return input.video;
}

function envConfig(provider: PublishingProvider): { clientId: string; clientSecret: string } {
  const prefix = provider.toUpperCase();
  return {
    // TikTok's OAuth client identifier is called client_key but deployments
    // configure it through the same CLIENT_ID env var used in .env.example.
    clientId: process.env[`${prefix}_CLIENT_ID`] ?? "",
    clientSecret: process.env[`${prefix}_CLIENT_SECRET`] ?? "",
  };
}

function requireConfig(provider: PublishingProvider): { clientId: string; clientSecret: string } {
  const cfg = envConfig(provider);
  if (!cfg.clientId || !cfg.clientSecret) throw new ProviderNotConfiguredError(provider);
  return cfg;
}

function expiresAtIso(expiresInSeconds: number | undefined): string | null {
  if (!expiresInSeconds || !Number.isFinite(expiresInSeconds)) return null;
  return new Date(Date.now() + expiresInSeconds * 1000).toISOString();
}

async function readJson(response: Response, provider: string): Promise<any> {
  const text = await response.text();
  let parsed: any = null;
  try {
    parsed = text ? JSON.parse(text) : null;
  } catch {
    /* fall through to status-based error */
  }
  if (!response.ok) {
    const message = parsed?.error?.message ?? parsed?.error_description ?? parsed?.message ?? `HTTP ${response.status}`;
    const category = response.status === 401 ? "needs_reauth" : response.status === 429 ? "rate_limited" : "provider_error";
    throw new ProviderApiError(`${provider} API error: ${message}`, response.status, category);
  }
  return parsed;
}

// ---------------------------------------------------------------------------
// YouTube (OAuth2 + Data API v3 resumable upload + Analytics API v2)
// ---------------------------------------------------------------------------

const YOUTUBE_SCOPES = [
  "https://www.googleapis.com/auth/youtube.upload",
  "https://www.googleapis.com/auth/youtube.readonly",
  "https://www.googleapis.com/auth/yt-analytics.readonly",
].join(" ");

class YouTubeClient implements PublishingProviderClient {
  constructor(private readonly fetchImpl: FetchLike) {}

  capabilities(): ProviderCapabilities {
    const { clientId, clientSecret } = envConfig("youtube");
    const configured = Boolean(clientId && clientSecret);
    return {
      provider: "youtube",
      oauthConfigured: configured,
      publishingSupported: configured,
      insightsSupported: configured,
      unavailableReason: configured ? undefined : "Set YOUTUBE_CLIENT_ID and YOUTUBE_CLIENT_SECRET to enable YouTube publishing.",
    };
  }

  authorizationUrl(state: string, redirectUri: string): string {
    const { clientId } = requireConfig("youtube");
    const url = new URL("https://accounts.google.com/o/oauth2/v2/auth");
    url.searchParams.set("client_id", clientId);
    url.searchParams.set("redirect_uri", redirectUri);
    url.searchParams.set("response_type", "code");
    url.searchParams.set("scope", YOUTUBE_SCOPES);
    url.searchParams.set("access_type", "offline");
    url.searchParams.set("prompt", "consent");
    url.searchParams.set("state", state);
    return url.toString();
  }

  private async tokenRequest(body: URLSearchParams): Promise<ProviderTokens> {
    const { clientId, clientSecret } = requireConfig("youtube");
    body.set("client_id", clientId);
    body.set("client_secret", clientSecret);
    const response = await this.fetchImpl("https://oauth2.googleapis.com/token", {
      method: "POST",
      headers: { "Content-Type": "application/x-www-form-urlencoded" },
      body: body.toString(),
    });
    const data = await readJson(response, "youtube");
    return {
      accessToken: data.access_token,
      refreshToken: data.refresh_token ?? null,
      expiresAt: expiresAtIso(data.expires_in),
      scopes: typeof data.scope === "string" ? data.scope.split(" ") : [],
    };
  }

  async exchangeCode(code: string, redirectUri: string) {
    const tokens = await this.tokenRequest(new URLSearchParams({
      code, grant_type: "authorization_code", redirect_uri: redirectUri,
    }));
    const userResponse = await this.fetchImpl("https://openidconnect.googleapis.com/v1/userinfo", {
      headers: { Authorization: `Bearer ${tokens.accessToken}` },
    });
    const user = await readJson(userResponse, "youtube");
    return { ...tokens, providerUserId: String(user.sub), username: user.name ?? user.email ?? null };
  }

  async refreshAccessToken(refreshToken: string): Promise<ProviderTokens> {
    const tokens = await this.tokenRequest(new URLSearchParams({
      refresh_token: refreshToken, grant_type: "refresh_token",
    }));
    return { ...tokens, refreshToken: tokens.refreshToken ?? refreshToken };
  }

  async revokeToken(accessToken: string): Promise<void> {
    await this.fetchImpl("https://oauth2.googleapis.com/revoke", {
      method: "POST",
      headers: { "Content-Type": "application/x-www-form-urlencoded" },
      body: new URLSearchParams({ token: accessToken }).toString(),
    }).catch(() => undefined);
  }

  async publishVideo(input: PublishVideoInput): Promise<{ providerPostId: string }> {
    requireConfig("youtube");
    const video = requireVideoBuffer(input, "youtube");
    const description = [input.description, ...input.hashtags.map((t) => (t.startsWith("#") ? t : `#${t}`))]
      .filter(Boolean)
      .join("\n\n");
    const initResponse = await this.fetchImpl(
      "https://www.googleapis.com/upload/youtube/v3/videos?uploadType=resumable&part=snippet,status",
      {
        method: "POST",
        headers: {
          Authorization: `Bearer ${input.accessToken}`,
          "Content-Type": "application/json",
          "X-Upload-Content-Type": "video/mp4",
          "X-Upload-Content-Length": String(video.byteLength),
        },
        body: JSON.stringify({
          snippet: { title: input.title.slice(0, 100), description: description.slice(0, 5000) },
          status: { privacyStatus: input.privacyStatus ?? "private", selfDeclaredMadeForKids: false },
        }),
      },
    );
    const uploadUrl = initResponse.headers.get("location");
    if (!initResponse.ok || !uploadUrl) {
      await readJson(initResponse, "youtube"); // throws with provider detail
      throw new ProviderApiError("youtube API error: resumable upload URL missing", initResponse.status, "provider_error");
    }
    const uploadResponse = await this.fetchImpl(uploadUrl, {
      method: "PUT",
      headers: { "Content-Type": "video/mp4" },
      body: new Uint8Array(video),
    });
    const data = await readJson(uploadResponse, "youtube");
    if (!data?.id) throw new ProviderApiError("youtube API error: upload returned no video id", uploadResponse.status, "provider_error");
    return { providerPostId: String(data.id) };
  }

  async fetchInsights(accessToken: string, providerPostId: string): Promise<PerformanceSnapshotInput[]> {
    requireConfig("youtube");
    const retrievedAt = new Date().toISOString();
    const params = new URLSearchParams({
      ids: "channel==MINE",
      metrics: "views,likes,comments,shares",
      filters: `video==${providerPostId}`,
      startDate: "2005-01-01",
      endDate: new Date().toISOString().slice(0, 10),
    });
    const response = await this.fetchImpl(`https://youtubeanalytics.googleapis.com/v2/reports?${params}`, {
      headers: { Authorization: `Bearer ${accessToken}` },
    });
    const data = await readJson(response, "youtube");
    const rows: number[][] = Array.isArray(data?.rows) ? data.rows : [];
    if (rows.length === 0) return []; // No data yet: absence, not zeros.
    const [views, likes, comments, shares] = rows[0];
    const source = "youtubeAnalytics v2 (channel reports, video filter)";
    const snapshots: PerformanceSnapshotInput[] = [];
    const push = (metric: string, value: number | undefined) => {
      if (typeof value === "number" && Number.isFinite(value)) snapshots.push({ metric, value, source, retrievedAt });
    };
    push("views", views); push("likes", likes); push("comments", comments); push("shares", shares);
    return snapshots;
  }
}

// ---------------------------------------------------------------------------
// TikTok (OAuth + Content Posting API, FILE_UPLOAD with chunking)
// ---------------------------------------------------------------------------

const TIKTOK_CHUNK_SIZE = 10 * 1024 * 1024;

class TikTokClient implements PublishingProviderClient {
  constructor(private readonly fetchImpl: FetchLike) {}

  capabilities(): ProviderCapabilities {
    const { clientId, clientSecret } = envConfig("tiktok");
    const configured = Boolean(clientId && clientSecret);
    return {
      provider: "tiktok",
      oauthConfigured: configured,
      publishingSupported: configured,
      insightsSupported: configured,
      unavailableReason: configured
        ? undefined
        : "Set TIKTOK_CLIENT_ID and TIKTOK_CLIENT_SECRET to enable TikTok publishing. Unaudited TikTok apps may only post privately.",
    };
  }

  authorizationUrl(state: string, redirectUri: string): string {
    const { clientId } = requireConfig("tiktok");
    const url = new URL("https://www.tiktok.com/v2/auth/authorize/");
    url.searchParams.set("client_key", clientId);
    url.searchParams.set("response_type", "code");
    url.searchParams.set("scope", "user.info.basic,video.publish,video.upload");
    url.searchParams.set("redirect_uri", redirectUri);
    url.searchParams.set("state", state);
    return url.toString();
  }

  private async tokenRequest(body: URLSearchParams): Promise<any> {
    const { clientId, clientSecret } = requireConfig("tiktok");
    body.set("client_key", clientId);
    body.set("client_secret", clientSecret);
    const response = await this.fetchImpl("https://open.tiktokapis.com/v2/oauth/token/", {
      method: "POST",
      headers: { "Content-Type": "application/x-www-form-urlencoded" },
      body: body.toString(),
    });
    const data = await readJson(response, "tiktok");
    if (data?.error) {
      throw new ProviderApiError(`tiktok API error: ${data.error.message ?? data.error}`, response.status, "provider_error");
    }
    return data;
  }

  async exchangeCode(code: string, redirectUri: string) {
    const data = await this.tokenRequest(new URLSearchParams({
      code, grant_type: "authorization_code", redirect_uri: redirectUri,
    }));
    const userResponse = await this.fetchImpl("https://open.tiktokapis.com/v2/user/info/?fields=open_id,display_name,username", {
      headers: { Authorization: `Bearer ${data.access_token}` },
    });
    const userData = await readJson(userResponse, "tiktok");
    const user = userData?.data?.user ?? {};
    return {
      accessToken: data.access_token,
      refreshToken: data.refresh_token ?? null,
      expiresAt: expiresAtIso(data.expires_in),
      scopes: typeof data.scope === "string" ? data.scope.split(",") : [],
      providerUserId: String(user.open_id ?? ""),
      username: user.username ?? user.display_name ?? null,
    };
  }

  async refreshAccessToken(refreshToken: string): Promise<ProviderTokens> {
    const data = await this.tokenRequest(new URLSearchParams({
      refresh_token: refreshToken, grant_type: "refresh_token",
    }));
    return {
      accessToken: data.access_token,
      refreshToken: data.refresh_token ?? refreshToken,
      expiresAt: expiresAtIso(data.expires_in),
      scopes: typeof data.scope === "string" ? data.scope.split(",") : [],
    };
  }

  async revokeToken(accessToken: string): Promise<void> {
    const { clientId, clientSecret } = requireConfig("tiktok");
    await this.fetchImpl("https://open.tiktokapis.com/v2/oauth/revoke/", {
      method: "POST",
      headers: { "Content-Type": "application/x-www-form-urlencoded" },
      body: new URLSearchParams({
        client_key: clientId, client_secret: clientSecret, token: accessToken,
      }).toString(),
    }).catch(() => undefined);
  }

  async publishVideo(input: PublishVideoInput): Promise<{ providerPostId: string }> {
    requireConfig("tiktok");
    const video = requireVideoBuffer(input, "tiktok");
    const total = video.byteLength;
    const initResponse = await this.fetchImpl("https://open.tiktokapis.com/v2/post/publish/content/init/", {
      method: "POST",
      headers: { Authorization: `Bearer ${input.accessToken}`, "Content-Type": "application/json" },
      body: JSON.stringify({
        post_info: {
          title: [input.title, ...input.hashtags.map((t) => (t.startsWith("#") ? t : `#${t}`))].join(" ").slice(0, 2200),
          privacy_level_option: input.privacyStatus === "public" ? "PUBLIC_TO_EVERYONE" : "SELF_ONLY",
          disable_comment: false,
        },
        source_info: {
          source: "FILE_UPLOAD",
          video_size: total,
          chunk_size: TIKTOK_CHUNK_SIZE,
          total_chunk_count: Math.max(1, Math.ceil(total / TIKTOK_CHUNK_SIZE)),
        },
      }),
    });
    const initData = await readJson(initResponse, "tiktok");
    const publishId = initData?.data?.publish_id;
    const uploadUrl = initData?.data?.upload_url;
    if (!publishId || !uploadUrl) {
      throw new ProviderApiError("tiktok API error: publish init returned no publish_id/upload_url", initResponse.status, "provider_error");
    }
    for (let start = 0; start < total; start += TIKTOK_CHUNK_SIZE) {
      const end = Math.min(start + TIKTOK_CHUNK_SIZE, total) - 1;
      const chunk = video.subarray(start, end + 1);
      const chunkResponse = await this.fetchImpl(uploadUrl, {
        method: "PUT",
        headers: {
          "Content-Type": "video/mp4",
          "Content-Range": `bytes ${start}-${end}/${total}`,
          "Content-Length": String(chunk.byteLength),
        },
        body: new Uint8Array(chunk),
      });
      if (!chunkResponse.ok && chunkResponse.status !== 206) {
        throw new ProviderApiError(`tiktok API error: chunk upload failed with HTTP ${chunkResponse.status}`, chunkResponse.status, "provider_error");
      }
    }
    return { providerPostId: String(publishId) };
  }

  async fetchInsights(accessToken: string, providerPostId: string): Promise<PerformanceSnapshotInput[]> {
    requireConfig("tiktok");
    const retrievedAt = new Date().toISOString();
    const response = await this.fetchImpl("https://open.tiktokapis.com/v2/video/list/?fields=view_count,like_count,comment_count,share_count", {
      method: "POST",
      headers: { Authorization: `Bearer ${accessToken}`, "Content-Type": "application/json" },
      body: JSON.stringify({ max_count: 20 }),
    });
    const data = await readJson(response, "tiktok");
    const videos: any[] = Array.isArray(data?.data?.videos) ? data.data.videos : [];
    const match = videos.find((v) => String(v.id) === providerPostId);
    if (!match) return [];
    const source = "TikTok Display API video/list (v2)";
    const snapshots: PerformanceSnapshotInput[] = [];
    const push = (metric: string, value: unknown) => {
      if (typeof value === "number" && Number.isFinite(value)) snapshots.push({ metric, value, source, retrievedAt });
    };
    push("views", match.view_count); push("likes", match.like_count);
    push("comments", match.comment_count); push("shares", match.share_count);
    return snapshots;
  }
}

// ---------------------------------------------------------------------------
// Meta (Instagram / Facebook) — Graph API publishing.
// Publishing is offered only when Meta OAuth app credentials are configured.
// Live activation additionally requires an approved Meta app and, for
// Instagram, a professional account linked to a Facebook Page. Rendered clips
// are delivered through short-lived signed URLs (see signPublishingMedia).
// ---------------------------------------------------------------------------
class MetaClient implements PublishingProviderClient {
  private readonly graphVersion = "v21.0";
  constructor(
    private readonly provider: "instagram" | "facebook",
    private readonly fetchImpl: FetchLike,
  ) {}

  private unavailableReason(): string {
    return `Meta ${this.provider} publishing requires an approved Meta app, a professional Instagram/creator account (Instagram) or a Facebook Page (Facebook), and a publicly reachable media URL. Rendered clips are private by default; use short-lived signed delivery URLs.`;
  }

  capabilities(): ProviderCapabilities {
    const { clientId, clientSecret } = envConfig("facebook");
    const configured = Boolean(clientId && clientSecret);
    return {
      provider: this.provider,
      oauthConfigured: configured,
      publishingSupported: configured,
      insightsSupported: configured,
      unavailableReason: configured ? undefined : this.unavailableReason(),
    };
  }

  authorizationUrl(state: string, redirectUri: string): string {
    const { clientId } = requireConfig("facebook");
    const url = new URL(`https://www.facebook.com/${this.graphVersion}/dialog/oauth`);
    url.searchParams.set("client_id", clientId);
    url.searchParams.set("redirect_uri", redirectUri);
    url.searchParams.set("state", state);
    url.searchParams.set("response_type", "code");
    url.searchParams.set("scope", this.provider === "instagram"
      ? "instagram_basic,instagram_content_publish,pages_show_list"
      : "pages_manage_posts,pages_read_engagement,pages_show_list");
    return url.toString();
  }

  private graph(token: string, path: string, init?: RequestInit): Promise<Response> {
    const url = new URL(`https://graph.facebook.com/${this.graphVersion}/${path}`);
    url.searchParams.set("access_token", token);
    return this.fetchImpl(url.toString(), init);
  }

  private async readJsonOk(response: Response, provider: string): Promise<any> {
    const text = await response.text();
    let parsed: any = null;
    try { parsed = text ? JSON.parse(text) : null; } catch { /* fall through */ }
    if (!response.ok) {
      const message = parsed?.error?.message ?? parsed?.error_description ?? parsed?.message ?? `HTTP ${response.status}`;
      let category: "rate_limited" | "provider_error" | "needs_reauth" = "provider_error";
      if (response.status === 401) category = "needs_reauth";
      else if (response.status === 429) category = "rate_limited";
      throw new ProviderApiError(`${provider} API error: ${message}`, response.status, category);
    }
    return parsed;
  }

  async exchangeCode(code: string, redirectUri: string) {
    const { clientId, clientSecret } = requireConfig("facebook");
    const tokenResponse = await this.fetchImpl(
      `https://graph.facebook.com/${this.graphVersion}/oauth/access_token?` +
      `client_id=${encodeURIComponent(clientId)}&client_secret=${encodeURIComponent(clientSecret)}` +
      `&redirect_uri=${encodeURIComponent(redirectUri)}&code=${encodeURIComponent(code)}`,
    );
    const data = await this.readJsonOk(tokenResponse, "facebook");
    const shortLived = String(data.access_token);
    const expiresAt = expiresAtIso(data.expires_in);

    // Exchange for a long-lived user access token where Meta supports it.
    let longLived = shortLived;
    let longLivedExpiresAt = expiresAt;
    try {
      const llResponse = await this.fetchImpl(
        `https://graph.facebook.com/${this.graphVersion}/oauth/access_token?` +
        `grant_type=fb_exchange_token&client_id=${encodeURIComponent(clientId)}` +
        `&client_secret=${encodeURIComponent(clientSecret)}&fb_exchange_token=${encodeURIComponent(shortLived)}`,
      );
      const llData = await this.readJsonOk(llResponse, "facebook");
      if (llData.access_token) {
        longLived = String(llData.access_token);
        longLivedExpiresAt = expiresAtIso(llData.expires_in) ?? expiresAt;
      }
    } catch {
      // Long-lived exchange is best-effort; continue with the short-lived token.
    }

    const meResponse = await this.graph(longLived, "me?fields=id,name");
    const me = meResponse?.ok ? await this.readJsonOk(meResponse, "facebook") : null;
    return {
      accessToken: longLived,
      refreshToken: null,
      expiresAt: longLivedExpiresAt,
      scopes: [] as string[],
      providerUserId: me?.id ? String(me.id) : "",
      username: me?.name ?? null,
    };
  }

  async refreshAccessToken(_refreshToken: string): Promise<ProviderTokens> {
    throw new ProviderCapabilityError("Meta long-lived tokens are refreshed by re-running the OAuth exchange; Meta does not issue refresh tokens.");
  }

  async revokeToken(accessToken: string): Promise<void> {
    const { clientId, clientSecret } = requireConfig("facebook");
    try {
      await this.fetchImpl(
        `https://graph.facebook.com/${this.graphVersion}/oauth/revoke?` +
        `client_id=${encodeURIComponent(clientId)}&client_secret=${encodeURIComponent(clientSecret)}` +
        `&access_token=${encodeURIComponent(accessToken)}`,
      );
    } catch {
      // Revocation is best-effort; mark client-side revocation regardless.
    }
  }

  // ------------------------------------------------------------------
  // Instagram: Graph API media container + publish flow
  // ------------------------------------------------------------------
  async publishVideo(input: PublishVideoInput): Promise<{ providerPostId: string }> {
    if (this.provider === "instagram") return this.publishInstagramReel(input);
    return this.publishFacebookVideo(input);
  }

  private async publishInstagramReel(input: PublishVideoInput): Promise<{ providerPostId: string }> {
    const { pageToken, instagramAccountId } = await this.pageAndInstagramAccount(input.accessToken);
    const mediaUrl = input.videoUrl;
    if (!mediaUrl || typeof mediaUrl !== "string") {
      throw new ProviderCapabilityError("Instagram video publishing requires a publicly reachable media URL.");
    }
    const target = instagramAccountId || "me";
    const createResponse = await this.fetchImpl(
      `https://graph.facebook.com/${this.graphVersion}/${encodeURIComponent(target)}/media`,
      {
        method: "POST",
        headers: { "Content-Type": "application/x-www-form-urlencoded" },
        body: new URLSearchParams({
          media_type: "REELS",
          video_url: mediaUrl,
          caption: [input.title, ...input.hashtags].filter(Boolean).join(" "),
          access_token: pageToken,
        }).toString(),
      },
    );
    const created = await this.readJsonOk(createResponse, "instagram");
    const creationId = String(created.id || "");
    if (!creationId) throw new ProviderApiError("Instagram media container was not created.", 502, "provider_error");

    const publishResponse = await this.fetchImpl(
      `https://graph.facebook.com/${this.graphVersion}/${encodeURIComponent(target)}/media_publish`,
      {
        method: "POST",
        headers: { "Content-Type": "application/x-www-form-urlencoded" },
        body: new URLSearchParams({
          creation_id: creationId,
          access_token: pageToken,
        }).toString(),
      },
    );
    const published = await this.readJsonOk(publishResponse, "instagram");
    return { providerPostId: String(published.id || creationId) };
  }

  private async publishFacebookVideo(input: PublishVideoInput): Promise<{ providerPostId: string }> {
    const { pageToken: accessToken } = await this.pageAndInstagramAccount(input.accessToken);
    const pageId = await this.pageIdFromToken(input.accessToken);
    const mediaUrl = input.videoUrl;
    if (!mediaUrl || typeof mediaUrl !== "string") {
      throw new ProviderCapabilityError("Facebook video publishing requires a publicly reachable media URL.");
    }
    const response = await this.fetchImpl(
      `https://graph.facebook.com/${this.graphVersion}/${pageId}/videos`,
      {
        method: "POST",
        headers: { "Content-Type": "application/x-www-form-urlencoded" },
        body: new URLSearchParams({
          file_url: mediaUrl,
          description: [input.title, ...input.hashtags].filter(Boolean).join(" "),
          access_token: accessToken,
        }).toString(),
      },
    );
    const data = await this.readJsonOk(response, "facebook");
    return { providerPostId: String(data.id || "") };
  }

  async fetchInsights(accessToken: string, providerPostId: string): Promise<PerformanceSnapshotInput[]> {
    const { pageToken } = await this.pageAndInstagramAccount(accessToken);
    const metrics = this.provider === "instagram"
      ? "impressions,reach,likes,comments,shares,saved,video_views,plays"
      : "page_post_engagements,page_video_views,page_video_unique_views";
    const response = await this.graph(pageToken, `${encodeURIComponent(providerPostId)}/insights?metric=${encodeURIComponent(metrics)}`);
    const data = await this.readJsonOk(response, this.provider);
    const snapshots: PerformanceSnapshotInput[] = [];
    const now = new Date().toISOString();
    for (const item of (data?.data ?? [])) {
      const values = item?.values ?? [];
      const latest = values[values.length - 1] ?? {};
      snapshots.push({
        metric: String(item?.title || item?.metric || "unknown"),
        value: Number(latest.value ?? 0),
        source: this.provider,
        retrievedAt: now,
      });
    }
    return snapshots;
  }

  /** Resolve a page access token (and linked Instagram account id when available) from a user access token. */
  private async pageAndInstagramAccount(userAccessToken: string): Promise<{ pageToken: string; instagramAccountId: string | null }> {
    const fields = this.provider === "instagram"
      ? "id,name,access_token,instagram_business_account{id}"
      : "id,name,access_token";
    const accountsResponse = await this.graph(userAccessToken, `me/accounts?fields=${encodeURIComponent(fields)}`);
    const accounts = await this.readJsonOk(accountsResponse, this.provider);
    const pageList = accounts?.data ?? [];
    if (!pageList.length) throw new ProviderApiError(`No Facebook Pages found for this account. ${this.provider === "instagram" ? "Instagram publishing requires a linked Facebook Page." : ""}`, 400, "provider_error");
    const chosen = this.provider === "instagram"
      ? pageList.find((p: any) => p.instagram_business_account?.id) ?? pageList[0]
      : pageList[0];
    const token = String(chosen.access_token || "");
    if (!token) throw new ProviderApiError("Page access token is not available.", 400, "provider_error");
    const igId = chosen.instagram_business_account?.id ?? null;
    return { pageToken: token, instagramAccountId: igId };
  }

  private async pageIdFromToken(userAccessToken: string): Promise<string> {
    const accountsResponse = await this.graph(userAccessToken, "me/accounts?fields=id,name,access_token");
    const accounts = await this.readJsonOk(accountsResponse, this.provider);
    const pageList = accounts?.data ?? [];
    if (!pageList.length) throw new ProviderApiError("No Facebook Pages found for this account.", 400, "provider_error");
    return String(pageList[0].id);
  }
}

export function getPublishingProvider(
  provider: PublishingProvider,
  fetchImpl: FetchLike = (input, init) => fetch(input, init),
): PublishingProviderClient {
  switch (provider) {
    case "youtube":
      return new YouTubeClient(fetchImpl);
    case "tiktok":
      return new TikTokClient(fetchImpl);
    case "instagram":
      return new MetaClient("instagram", fetchImpl);
    case "facebook":
      return new MetaClient("facebook", fetchImpl);
  }
}

export function publishingCapabilities(
  fetchImpl?: FetchLike,
): Record<PublishingProvider, ProviderCapabilities> {
  const providers: PublishingProvider[] = ["youtube", "tiktok", "instagram", "facebook"];
  return Object.fromEntries(
    providers.map((p) => [p, getPublishingProvider(p, fetchImpl).capabilities()]),
  ) as Record<PublishingProvider, ProviderCapabilities>;
}
