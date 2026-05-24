/**
 * OAuth-related types
 */

export interface OAuthIntegration {
  id: string;
  userId: string;
  provider: 'tiktok' | 'youtube' | 'instagram' | 'facebook';
  providerUserId: string;
  providerUsername?: string;
  accessToken: string;
  refreshToken?: string;
  tokenExpiresAt?: Date;
  connectedAt: Date;
  lastUsedAt?: Date;
  isActive: boolean;
  scopes: string[];
  metadata?: Record<string, any>;
}

export interface OAuthIntegrationStatus {
  provider: string;
  isConnected: boolean;
  connectedSince?: Date;
  username?: string;
  profileImage?: string;
  expiresIn?: number;
}
