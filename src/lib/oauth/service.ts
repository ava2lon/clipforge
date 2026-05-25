/**
 * Strict structural contract for incoming Authorization URL generation vectors.
 */
export interface AuthorizationUrlOptions {
  provider: "google" | "github" | string;
  state: string;
  codeChallenge: string;
  redirectUri?: string;
}

/**
 * Strict structural contract for token exchanges.
 */
export interface TokenExchangeOptions {
  provider: string;
  code: string;
  codeVerifier: string;
  redirectUri?: string;
}

export class OAuthService {
  /**
   * Generates a fully qualified provider authorization URI string.
   */
  static generateAuthorizationUrl(options: AuthorizationUrlOptions): string {
    const { provider, state, codeChallenge, redirectUri } = options;

    const baseUrls: Record<string, string> = {
      google: "https://accounts.google.com/o/oauth2/v2/auth",
      github: "https://github.com/login/oauth/authorize",
    };

    const rootUrl = baseUrls[provider.toLowerCase()];
    if (!rootUrl) {
      throw new Error(`Unsupported OAuth provider pipeline tracking target: '${provider}'`);
    }

    const params = new URLSearchParams({
      client_id: process.env[`${provider.toUpperCase()}_CLIENT_ID`] || "",
      redirect_uri: redirectUri || process.env[`${provider.toUpperCase()}_REDIRECT_URI`] || "",
      response_type: "code",
      state: state,
    });

    if (provider.toLowerCase() === "google") {
      params.append("scope", "openid email profile");
      params.append("code_challenge", codeChallenge);
      params.append("code_challenge_method", "S256");
      params.append("access_type", "offline");
      params.append("prompt", "consent");
    } else if (provider.toLowerCase() === "github") {
      params.append("scope", "read:user user:email");
    }

    return `${rootUrl}?${params.toString()}`;
  }

  /**
   * Structural Object Parameter Token Exchange Pipeline Method.
   */
  static async exchangeCodeForTokens(options: TokenExchangeOptions): Promise<any> {
    const { provider, code, codeVerifier, redirectUri } = options;

    const tokenUrls: Record<string, string> = {
      google: "https://oauth2.googleapis.com/token",
      github: "https://github.com/login/oauth/access_token",
    };

    const targetUrl = tokenUrls[provider.toLowerCase()];
    if (!targetUrl) {
      throw new Error(`Unsupported OAuth provider exchange block target: '${provider}'`);
    }

    const bodyParams = new URLSearchParams({
      client_id: process.env[`${provider.toUpperCase()}_CLIENT_ID`] || "",
      client_secret: process.env[`${provider.toUpperCase()}_CLIENT_SECRET`] || "",
      code,
      grant_type: "authorization_code",
      redirect_uri: redirectUri || process.env[`${provider.toUpperCase()}_REDIRECT_URI`] || "",
    });

    if (provider.toLowerCase() === "google" && codeVerifier) {
      bodyParams.append("code_verifier", codeVerifier);
    }

    const response = await fetch(targetUrl, {
      method: "POST",
      headers: {
        "Content-Type": "application/x-www-form-urlencoded",
        Accept: "application/json",
      },
      body: bodyParams.toString(),
    });

    if (!response.ok) {
      const errorPayload = await response.text();
      throw new Error(`OAuth provider token exchange pipeline failure: ${errorPayload}`);
    }

    return response.json();
  }

  /**
   * FIX WRAPPER: Positional parameter alias required by your callback endpoint.
   * Maps legacy (provider, code) structures cleanly into structural engines.
   */
  static async exchangeCodeForToken(provider: string, code: string): Promise<{ accessToken: string; [key: string]: any }> {
    const rawTokens = await this.exchangeCodeForTokens({
      provider,
      code,
      codeVerifier: "", // Fallback empty context flag for callback routes
    });

    // Normalize output variant keys to resolve type error bounds (GitHub returns access_token, Google returns access_token)
    return {
      ...rawTokens,
      accessToken: rawTokens.access_token || rawTokens.accessToken,
    };
  }

  /**
   * FIX ADDITION: Resolves missing profile processing loop inside the callback router.
   */
  static async getUserInfo(provider: string, accessToken: string): Promise<any> {
    const profileUrls: Record<string, string> = {
      google: "https://www.googleapis.com/oauth2/v3/userinfo",
      github: "https://api.github.com/user",
    };

    const targetUrl = profileUrls[provider.toLowerCase()];
    if (!targetUrl) {
      throw new Error(`Unsupported profile extraction destination: '${provider}'`);
    }

    const response = await fetch(targetUrl, {
      headers: {
        Authorization: `Bearer ${accessToken}`,
        Accept: "application/json",
      },
    });

    if (!response.ok) {
      const errorPayload = await response.text();
      throw new Error(`Failed to extract OAuth profile telemetry matrices: ${errorPayload}`);
    }

    return response.json();
  }
}
