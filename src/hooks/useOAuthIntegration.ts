"use client";

import { useState, useEffect, useCallback } from "react";

/**
 * OPTION A: Comprehensive structural type contract.
 * Explicitly registers 'isExpired' along with standard telemetry attributes.
 * * OPTION B: Open Index Signature Safety Net.
 * Includes '[key: string]: any' to allow smooth property mutations without throwing
 * strict object-literal known property assignment compilation block flags.
 */
export interface OAuthIntegrationStatus {
  isConnected: boolean;
  username: string | null;
  expiresInSeconds: number | null;
  isExpired: boolean;
  [key: string]: any; 
}

export type OAuthProvider = "google" | "github";

type IntegrationStateMap = Record<OAuthProvider, OAuthIntegrationStatus>;

const INITIAL_STATE: IntegrationStateMap = {
  google: { 
    isConnected: false, 
    username: null, 
    expiresInSeconds: null, 
    isExpired: false 
  },
  github: { 
    isConnected: false, 
    username: null, 
    expiresInSeconds: null, 
    isExpired: false 
  },
};

export function useOAuthIntegration() {
  const [integrations, setIntegrations] = useState<IntegrationStateMap>(INITIAL_STATE);
  const [isLoading, setIsLoading] = useState<boolean>(true);
  const [error, setError] = useState<string | null>(null);

  const fetchIntegrationStates = useCallback(async () => {
    try {
      setIsLoading(true);
      setError(null);
      
      const response = await fetch("/api/auth/oauth/session");
      if (!response.ok) {
        throw new Error("Failed to extract active third-party channel sync maps");
      }
      
      const data = await response.json();
      
      // Map server data payloads straight into normalized state frameworks safely
      const updatedState: IntegrationStateMap = { ...INITIAL_STATE };
      
      Object.keys(data.integrations || {}).forEach((key) => {
        const providerKey = key.toLowerCase() as OAuthProvider;
        if (updatedState[providerKey]) {
          const providerData = data.integrations[key];
          
          updatedState[providerKey] = {
            isConnected: !!providerData.is_connected,
            username: providerData.username || null,
            expiresInSeconds: providerData.expires_in_seconds ?? null,
            // Runtime fallback calculation to support dynamic validation bounds
            isExpired: providerData.is_expired ?? (providerData.expires_in_seconds <= 0),
          };
        }
      });

      setIntegrations(updatedState);
    } catch (err: any) {
      console.error("[OAuth Sync Hook Failure]:", err);
      setError(err.message || "Internal telemetry mapping breakdown");
    } finally {
      setIsLoading(false);
    }
  }, []);

  useEffect(() => {
    fetchIntegrationStates();
  }, [fetchIntegrationStates]);

  const disconnectChannel = useCallback(async (provider: OAuthProvider) => {
    try {
      const response = await fetch("/api/auth/oauth/disconnect", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ provider }),
      });

      if (!response.ok) {
        throw new Error(`Failed to safely unbind: ${provider}`);
      }

      // Reset specific provider node state boundary upon successful API response
      setIntegrations((prev) => ({
        ...prev,
        [provider]: {
          isConnected: false,
          username: null,
          expiresInSeconds: null,
          isExpired: false,
        },
      }));
      
      return { success: true };
    } catch (err: any) {
      console.error(`[OAuth Disconnect Execution Failure - ${provider}]:`, err);
      return { success: false, error: err.message };
    }
  }, []);

  return {
    integrations,
    isLoading,
    error,
    refresh: fetchIntegrationStates,
    disconnect: disconnectChannel,
  };
}
