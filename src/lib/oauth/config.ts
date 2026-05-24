/**
 * OAuth 2.0 Configuration Matrix for Social Video Publishers
 */

export const OAUTH_PROVIDERS = ["tiktok", "youtube", "instagram", "facebook"] as const;
export type OAuthProviderId = (typeof OAUTH_PROVIDERS)[number];

export interface OAuthProviderConfig {
  id: OAuthProviderId;
  name: string;
  clientId: string;
  clientSecret: string;
  authorizationUrl: string;
  tokenUrl: string;
  userInfoUrl: string;
  scopes: string[];
  redirectUri: string;
  additionalParams?: Record<string, string>; // Maps critical platform-specific query parameters
}

// Immutable definition dictionary capturing absolute modern platform hostnames
const PROVIDER_MANIFEST: Record<OAuthProviderId, Omit<OAuthProviderConfig, "clientId" | "clientSecret" | "redirectUri">> = {
  tiktok: {
    id: "tiktok",
    name: "TikTok",
    // Modern v2 production endpoints for content publishing and token exchanges
    authorizationUrl: "https://www.tiktok.com/v2/auth/authorize/",
    tokenUrl: "https://open.tiktokapis.com/v2/oauth/token/",
    userInfoUrl: "https://open.tiktokapis.com/v2/user/info/",
    scopes: [
      "user.info.basic",
      "user.info.profile",
      "video.list",
      "video.upload",
      "video.publish"
    ],
    additionalParams: {
      // Standardizes cross-origin request configurations across clients
      client_key: "CLIENT_ID_PLACEHOLDER" 
    }
  },
  youtube: {
    id: "youtube",
    name: "YouTube",
    authorizationUrl: "https://accounts.google.com/o/oauth2/v2/auth",
    tokenUrl: "https://oauth2.googleapis.com/token",
    userInfoUrl: "https://www.googleapis.com/oauth2/v3/userinfo",
    scopes: [
      "https://www.googleapis.com/auth/youtube.upload",
      "https://www.googleapis.com/auth/youtube.readonly",
      "https://www.googleapis.com/auth/userinfo.profile",
      "https://www.googleapis.com/auth/userinfo.email"
    ],
    additionalParams: {
      // Forces Google to return a refresh_token on initial authorization
      access_type: "offline",
      prompt: "consent"
    }
  },
  instagram: {
    id: "instagram",
    name: "Instagram",
    // Instagram Graph API for Meta App Configurations
    authorizationUrl: "https://www.facebook.com/v18.0/dialog/oauth",
    tokenUrl: "https://graph.facebook.com/v18.0/oauth/access_token",
    userInfoUrl: "https://graph.facebook.com/v18.0/me",
    scopes: [
      "instagram_basic",
      "instagram_content_publish",
      "pages_read_engagement",
      "pages_show_list"
    ]
  },
  facebook: {
    id: "facebook",
    name: "Facebook",
    authorizationUrl: "https://www.facebook.com/v18.0/dialog/oauth",
    tokenUrl: "https://graph.facebook.com/v18.0/oauth/access_token",
    userInfoUrl: "https://graph.facebook.com/v18.0/me",
    scopes: [
      "pages_read_engagement",
      "pages_manage_posts",
      "pages_manage_engagement",
      "pages_show_list"
    ]
  }
};

/**
 * Extracts, constructs, and fully validates a provider's configuration mapping profile.
 * Throws runtime verification exceptions to isolate broken environment initializations early.
 */
export const getOAuthProvider = (providerId: string): OAuthProviderConfig => {
  const normalizedId = providerId.toLowerCase() as OAuthProviderId;
  const baseConfig = PROVIDER_MANIFEST[normalizedId];

  if (!baseConfig) {
    throw new Error(`[OAuth Config Error]: Specified provider target '${providerId}' is unsupported.`);
  }

  // Enforce consistent casing across standard ecosystem configuration strings
  const envPrefix = normalizedId.toUpperCase();
  
  const clientId = process.env[`NEXT_PUBLIC_${envPrefix}_CLIENT_ID`] || process.env[`${envPrefix}_CLIENT_ID`];
  const clientSecret = process.env[`${envPrefix}_CLIENT_SECRET`];
  const appUrl = process.env.NEXT_PUBLIC_APP_URL;

  // Runtime Assertions: Enforce system variable hydration before executing handshakes
  if (!clientId) {
    throw new Error(`[OAuth System Core Mismatch]: Missing credential token 'NEXT_PUBLIC_${envPrefix}_CLIENT_ID'`);
  }
  if (!clientSecret) {
    throw new Error(`[OAuth System Core Mismatch]: Missing credential token '${envPrefix}_CLIENT_SECRET'`);
  }
  if (!appUrl) {
    throw new Error("[OAuth System Core Mismatch]: Global configuration parameter 'NEXT_PUBLIC_APP_URL' must be resolved.");
  }

  // Explicitly points straight to your unified endpoint listener: /api/auth/oauth/callback
  const redirectUri = `${appUrl}/api/auth/oauth/callback`;

  // Dynamic template string substitution for client key mappings (e.g., TikTok v2 requirements)
  if (baseConfig.additionalParams && baseConfig.additionalParams.client_key) {
    baseConfig.additionalParams.client_key = clientId;
  }

  return {
    ...baseConfig,
    clientId,
    clientSecret,
    redirectUri
  };
};
