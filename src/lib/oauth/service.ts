/**
 * OAuth Service for handling OAuth flows
 */

import { getOAuthProvider, OAuthProvider } from './config';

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
   * Generate OAuth authorization URL
   */
  static generateAuthorizationUrl(
    providerId: string,
    state: string,
    customScopes?: string[]
  ): string {
    const provider = getOAuthProvider(providerId);
    if (!provider) throw new Error(`Unknown OAuth provider: ${providerId}`);

    const params = new URLSearchParams({
      client_id: provider.clientId,
      redirect_uri: provider.redirectUri,
      response_type: 'code',
      scope: (customScopes || provider.scopes).join(' '),
      state,
    });

    // Add provider-specific parameters
    if (providerId === 'tiktok') {
      params.append('scope', params.get('scope') || '');
    }

    return `${provider.authorizationUrl}?${params.toString()}`;
  }

  /**
   * Exchange authorization code for tokens
   */
  static async exchangeCodeForToken(
    providerId: string,
    code: string
  ): Promise<OAuthToken> {
    const provider = getOAuthProvider(providerId);
    if (!provider) throw new Error(`Unknown OAuth provider: ${providerId}`);

    const payload: Record<string, string> = {
      client_id: provider.clientId,
      client_secret: provider.clientSecret,
      code,
      grant_type: 'authorization_code',
      redirect_uri: provider.redirectUri,
    };

    const response = await fetch(provider.tokenUrl, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/x-www-form-urlencoded',
      },
      body: new URLSearchParams(payload),
    });

    if (!response.ok) {
      const error = await response.json();
      throw new Error(`OAuth token exchange failed: ${error.error_description || error.message}`);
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
   * Refresh OAuth token
   */
  static async refreshToken(
    providerId: string,
    refreshToken: string
  ): Promise<OAuthToken> {
    const provider = getOAuthProvider(providerId);
    if (!provider) throw new Error(`Unknown OAuth provider: ${providerId}`);
    if (!refreshToken) throw new Error('Refresh token is required');

    const payload: Record<string, string> = {
      client_id: provider.clientId,
      client_secret: provider.clientSecret,
      refresh_token: refreshToken,
      grant_type: 'refresh_token',
    };

    const response = await fetch(provider.tokenUrl, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/x-www-form-urlencoded',
      },
      body: new URLSearchParams(payload),
    });

    if (!response.ok) {
      const error = await response.json();
      throw new Error(`Token refresh failed: ${error.error_description || error.message}`);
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
   * Get user information using access token
   */
  static async getUserInfo(
    providerId: string,
    accessToken: string
  ): Promise<OAuthUser> {
    const provider = getOAuthProvider(providerId);
    if (!provider) throw new Error(`Unknown OAuth provider: ${providerId}`);

    const headers: Record<string, string> = {
      Authorization: `Bearer ${accessToken}`,
    };

    // Add provider-specific headers
    if (providerId === 'tiktok') {
      headers['Content-Type'] = 'application/json';
    }

    const response = await fetch(provider.userInfoUrl, { headers });

    if (!response.ok) {
      throw new Error(`Failed to fetch user info from ${providerId}`);
    }

    const data = await response.json();

    // Parse provider-specific user data
    return this.parseUserData(providerId, data);
  }

  /**
   * Parse user data based on provider
   */
  private static parseUserData(providerId: string, data: any): OAuthUser {
    switch (providerId) {
      case 'tiktok':
        return {
          id: data.data?.user?.open_id || data.user?.open_id || '',
          name: data.data?.user?.display_name || '',
          username: data.data?.user?.username || '',
          profileImage: data.data?.user?.avatar_large_url || '',
        };

      case 'youtube':
        return {
          id: data.id || '',
          name: data.name || '',
          email: data.email || '',
          profileImage: data.picture || '',
        };

      case 'instagram':
        return {
          id: data.id || '',
          username: data.username || '',
          name: data.name || '',
          profileImage: data.profile_picture_url || '',
        };

      case 'facebook':
        return {
          id: data.id || '',
          name: data.name || '',
          email: data.email || '',
          profileImage: data.picture?.data?.url || '',
        };

      default:
        throw new Error(`Unknown provider: ${providerId}`);
    }
  }

  /**
   * Revoke OAuth token
   */
  static async revokeToken(providerId: string, accessToken: string): Promise<void> {
    // Implementation depends on provider's revocation endpoint
    // This is a placeholder - each provider has different requirements
    console.log(`Revoking token for ${providerId}`);
  }
}
