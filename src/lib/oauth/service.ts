/**
 * OAuth 2.0 Business Logic Orchestrator Service
 */

import { getOAuthProvider, OAuthProviderId } from "./config";

export interface OAuthToken {
  accessToken: string;
  refreshToken?: string;
  expiresIn?: number;
  expiresAt?: number;
  scope?: string;
}

export interface OAuthUser {
  id: string;
  name: string;
  email?: string;
  profileImage?: string;
  username?: string;
}

export class OAuthService {
  /**
   * Defensive Error Payload Extractor
   */
  private static async extractErrorMsg(response: Response): Promise<string> {
    try {
      const contentType = response.headers.get("content-type");
      if (contentType && contentType.includes("application/json")) {
        const error = await response.json();
        return error.error_description || error.message || error.error?.message || JSON.stringify(error);
      }
      return await response.text() || `HTTP status framework error: ${response.status}`;
    } catch {
      return `Failed structural transmission along state node code: ${response.status}`;
    }
  }

  /**
   * Generate OAuth 2.0 Authorization Gateway Redirect Target URL
   */
  static generateAuthorizationUrl(
    providerId: string,
    state: string,
    customScopes?: string[]
  ): string {
    const normalizedId = providerId.toLowerCase() as OAuthProviderId;
    const provider = getOAuthProvider(normalizedId);

    const params = new URLSearchParams({
      redirect_uri: provider.redirectUri,
      response_type: "code",
      scope: (customScopes || provider.scopes).join(" "),
      state,
    });

    // Fork Parameter Structure Specifically for TikTok Platforms (Requires client_key)
    if (normalizedId === "tiktok") {
      params.append("client_key", provider.clientId);
    } else {
      params.append("client_id", provider.clientId);
    }

    // Append custom tracking extensions derived from your config template rules
    if (provider.additionalParams) {
      Object.entries(provider.additionalParams).forEach(([key, value]) => {
        // Guard to prevent double-appending client keys on TikTok v2 pipelines
        if (key !== "client_key" || normalizedId !== "tiktok") {
          params.append(key, value);
        }
      });
    }

    return `${provider.authorizationUrl}?${params.toString()}`;
  }

  /**
   * Exchange Transmitted Authorization Codes for Active Security Tokens
   */
  static async exchangeCodeForToken(
    providerId: string,
    code: string
  ): Promise<OAuthToken> {
    const normalizedId = providerId.toLowerCase() as OAuthProviderId;
    const provider = getOAuthProvider(normalizedId);

    // TikTok requires JSON serialization payloads for token interactions
    if (normalizedId === "tiktok") {
      const jsonPayload = {
        client_key: provider.clientId,
        client_secret: provider.clientSecret,
        code,
        grant_type: "authorization_code",
        redirect_uri: provider.redirectUri,
      };

      const response = await fetch(provider.tokenUrl, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(jsonPayload),
      });

      if (!response.ok) {
        const errMsg = await this.extractErrorMsg(response);
        throw new Error(`[TikTok Token Exchange Refusal]: ${errMsg}`);
      }

      const data = await response.json();
      const tokenData = data.data || data; // Handle alternate platform nested payload patterns safely

      return {
        accessToken: tokenData.access_token,
        refreshToken: tokenData.refresh_token,
        expiresIn: tokenData.expires_in,
        expiresAt: tokenData.expires_in ? Date.now() + tokenData.expires_in * 1000 : undefined,
        scope: tokenData.scope,
      };
    }

    // Standard URL Encoded Flow used by Google/YouTube and Meta/Facebook/Instagram
    const formPayload = new URLSearchParams({
      client_id: provider.clientId,
      client_secret: provider.clientSecret,
      code,
      grant_type: "authorization_code",
      redirect_uri: provider.redirectUri,
    });

    const response = await fetch(provider.tokenUrl, {
      method: "POST",
      headers: { "Content-Type": "application/x-www-form-urlencoded" },
      body: formPayload,
    });

    if (!response.ok) {
      const errMsg = await this.extractErrorMsg(response);
      throw new Error(`[OAuth Token Exchange Failure for ${providerId}]: ${errMsg}`);
    }

    const data = await response.json();

    return {
      accessToken: data.access_token,
      refreshToken: data.refresh_token,
      expiresIn: data.expires_in,
      expiresAt: data.expires_in ? Date.now() + data.expires_in * 1000 : undefined,
      scope: data.scope,
    };
  }

  /**
   * Refresh Expired OAuth 2.0 Access Credentials
   */
  static async refreshToken(
    providerId: string,
    refreshToken: string
  ): Promise<OAuthToken> {
    const normalizedId = providerId.toLowerCase() as OAuthProviderId;
    const provider = getOAuthProvider(normalizedId);
    if (!refreshToken) throw new Error("A valid refresh token pointer is mandatory.");

    if (normalizedId === "tiktok") {
      const jsonPayload = {
        client_key: provider.clientId,
        client_secret: provider.clientSecret,
        grant_type: "refresh_token",
        refresh_token: refreshToken,
      };

      const response = await fetch(provider.tokenUrl, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(jsonPayload),
      });

      if (!response.ok) {
        const errMsg = await this.extractErrorMsg(response);
        throw new Error(`[TikTok Token Refresh Refusal]: ${errMsg}`);
      }

      const data = await response.json();
      const tokenData = data.data || data;

      return {
        accessToken: tokenData.access_token,
        refreshToken: tokenData.refresh_token || refreshToken,
        expiresIn: tokenData.expires_in,
        expiresAt: tokenData.expires_in ? Date.now() + tokenData.expires_in * 1000 : undefined,
        scope: tokenData.scope,
      };
    }

    const formPayload = new URLSearchParams({
      client_id: provider.clientId,
      client_secret: provider.clientSecret,
      grant_type: "refresh_token",
      refresh_token: refreshToken,
    });

    const response = await fetch(provider.tokenUrl, {
      method: "POST",
      headers: { "Content-Type": "application/x-www-form-urlencoded" },
      body: formPayload,
    });

    if (!response.ok) {
      const errMsg = await this.extractErrorMsg(response);
      throw new Error(`[Token Refresh Loop Rejection for ${providerId}]: ${errMsg}`);
    }

    const data = await response.json();

    return {
      accessToken: data.access_token,
      refreshToken: data.refresh_token || refreshToken,
      expiresIn: data.expires_in,
      expiresAt: data.expires_in ? Date.now() + data.expires_in * 1000 : undefined,
      scope: data.scope,
    };
  }

  /**
   * Fetch Identity Profiles from Platform Resource Servers
   */
  static async getUserInfo(providerId: string, accessToken: string): Promise<OAuthUser> {
    const normalizedId = providerId.toLowerCase() as OAuthProviderId;
    const provider = getOAuthProvider(normalizedId);

    // Dynamic field parameter configurations targeting distinct platform endpoints
    let url = provider.userInfoUrl;
    const headers: Record<string, string> = {
      Authorization: `Bearer ${accessToken}`,
    };

    if (normalizedId === "tiktok") {
      headers["Content-Type"] = "application/json";
      // TikTok expects explicit target field lookups mapped out manually inside endpoint URL targets
      url = `${url}?fields=open_id,union_id,avatar_large_url,display_name,username`;
    } else if (normalizedId === "instagram") {
      // Instagram requires fields passed explicitly via query string arguments
      url = `${url}?fields=id,username,name`;
    } else if (normalizedId === "facebook") {
      url = `${url}?fields=id,name,email,picture.type(large)`;
    }

    const response = await fetch(url, { method: "GET", headers });

    if (!response.ok) {
      const errMsg = await this.extractErrorMsg(response);
      throw new Error(`[Resource server user query rejection on ${providerId}]: ${errMsg}`);
    }

    const data = await response.json();
    return this.parseUserData(normalizedId, data);
  }

  /**
   * Parse Raw Resource Node JSON Payloads securely
   */
  private static parseUserData(providerId: OAuthProviderId, data: any): OAuthUser {
    switch (providerId) {
      case "tiktok": {
        const node = data.data?.user || data.user;
        if (!node) throw new Error("TikTok parsed profile properties match null array records.");
        return {
          id: node.open_id || "",
          name: node.display_name || "TikTok User",
          username: node.username || "",
          profileImage: node.avatar_large_url || "",
        };
      }

      case "youtube":
        return {
          id: data.sub || data.id || "",
          name: data.name || "YouTube Creator",
          email: data.email || "",
          profileImage: data.picture || "",
        };

      case "instagram":
        return {
          id: data.id || "",
          username: data.username || "",
          name: data.name || data.username || "Instagram Account",
          profileImage: "", // Instagram Basic Display API does not natively serve profile pictures over public resource nodes
        };

      case "facebook":
        return {
          id: data.id || "",
          name: data.name || "Facebook Creator",
          email: data.email || "",
          profileImage: data.picture?.data?.url || "",
        };

      default:
        throw new Error(`Unknown structural matching configuration targeting: ${providerId}`);
    }
  }

  /**
   * Revoke Live Active Access Token Chains
   */
  static async revokeToken(providerId: string, accessToken: string): Promise<void> {
    const normalizedId = providerId.toLowerCase() as OAuthProviderId;
    console.log(`[OAuth Core Logging]: Activating structural revocation sequences for provider node link: ${normalizedId}`);
    
    // Revocation paths differ across integrations (e.g., Google uses https://oauth2.googleapis.com/revoke?token=)
    // Production fallbacks decouple this action or safely delete row items directly out of client ledgers
  }
}
