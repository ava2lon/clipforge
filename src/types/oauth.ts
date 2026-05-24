/**
 * OAuth Token Integration & Lifecycle Type Definitions
 */

import type { TargetPlatform } from "./database";

export const INTEGRATION_STATUS_STATES = ["active", "expired", "revoked", "suspended"] as const;
export type IntegrationStatusState = (typeof INTEGRATION_STATUS_STATES)[number];

/**
 * Persisted OAuth Security Access Tokens Integration Payload Matrix
 * Maps 1:1 with your encrypted database table: user_oauth_integrations
 */
export interface OAuthIntegration {
  id: string;                  // Primary key token mapping uuid
  userId: string;              // Owner relationship identifier (auth.users UUID)
  workspaceId: string;         // Enforces multi-tenant workspace isolation boundaries
  provider: TargetPlatform;    // Type-safe platform identifier matching database enum targets
  providerUserId: string;      // The absolute immutable remote user ID returned from the provider node
  providerUsername: string | null;
  providerProfileImage: string | null;
  
  // Encryption Token Fields
  accessToken: string;         // Encrypted access token stored at rest in the database
  refreshToken: string | null; // Encrypted long-lived refresh token (null if platform doesn't return one)
  tokenType: "Bearer" | string;
  
  // Serialization Safe Lifecycle Trackers (ISO 8601 Strings to prevent Next.js SSR dehydration breaks)
  tokenExpiresAt: string | null; // Null indicates token never expires (e.g., specific permanent page tokens)
  connectedAt: string;         
  lastUsedAt: string | null;
  
  status: IntegrationStatusState; // Replaces basic boolean flags with explicit state flags
  scopes: string[];            // Exact structural permission paths approved by the client authorization handshake
  
  /**
   * Platform-specific metadata blobs.
   * e.g., YouTube channel statistics, Instagram Business account pairings, or TikTok creator tier classifications.
   */
  metadata: Record<string, unknown> | null; 
}

/**
 * Clean UI Transformation Payload Schema
 * Used to securely project connection status arrays to dashboards without leaking access tokens.
 */
export interface OAuthIntegrationStatus {
  provider: TargetPlatform;
  isConnected: boolean;
  status: IntegrationStatusState;
  connectedSince: string | null;
  username: string | null;
  profileImage: string | null;
  
  // Telemetry properties to manage proactive client-side refresh triggers
  isNearExpiry: boolean;       // Flags if the active session token expires within a 5-minute safety window
  expiresInSeconds: number | null; 
}
