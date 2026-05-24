"use client";

import { useState, useEffect, useCallback, useRef } from "react";
import { createClient } from "@supabase/supabase-js";
import type { OAuthIntegrationStatus } from "@/types/oauth";

// Native array matrix mapping valid platform channels
export const OAUTH_PROVIDERS = ["tiktok", "youtube", "instagram", "facebook"] as const;
export type OAuthProvider = (typeof OAUTH_PROVIDERS)[number];

// Record structure maps execution states independently per provider block
export type ProviderOperationState = Record<OAuthProvider, boolean>;

export function useOAuthIntegration() {
  const [statuses, setStatuses] = useState<Record<OAuthProvider, OAuthIntegrationStatus>>({
    tiktok: { isConnected: false, connectedSince: null, username: null, expiresInSeconds: null, isExpired: false },
    youtube: { isConnected: false, connectedSince: null, username: null, expiresInSeconds: null, isExpired: false },
    instagram: { isConnected: false, connectedSince: null, username: null, expiresInSeconds: null, isExpired: false },
    facebook: { isConnected: false, connectedSince: null, username: null, expiresInSeconds: null, isExpired: false },
  });

  const [isLoading, setIsLoading] = useState<boolean>(true);
  const [error, setError] = useState<string | null>(null);

  // Per-provider operational status grids prevent layout blocking across modules
  const [actionLoading, setActionLoading] = useState<ProviderOperationState>({
    tiktok: false,
    youtube: false,
    instagram: false,
    facebook: false,
  });

  // Track the active component lifecycles via refs to completely cut off async state leakage on unmounts
  const isMountedRef = useRef<boolean>(true);

  useEffect(() => {
    return () => {
      isMountedRef.current = false;
    };
  }, []);

  /**
   * Helper utility to safely scale mutation flags across isolated providers
   */
  const setProviderLoading = useCallback((provider: OAuthProvider, state: boolean) => {
    setActionLoading((prev) => ({ ...prev, [provider]: state }));
  }, []);

  /**
   * Pipeline Telemetry Audit Fetcher
   */
  const fetchStatuses = useCallback(async () => {
    if (!isMountedRef.current) return;
    setIsLoading(true);
    setError(null);

    try {
      const response = await fetch("/api/auth/oauth/status", {
        method: "GET",
        headers: { "Cache-Control": "no-cache" }
      });

      if (!response.ok) {
        const errorFrame = await response.json().catch(() => ({}));
        throw new Error(errorFrame.message || `Status synchronization failed with code: ${response.status}`);
      }

      const data = await response.json();
      
      if (isMountedRef.current && data.success) {
        setStatuses(data.integrations);
      }
    } catch (err) {
      if (!isMountedRef.current) return;
      const message = err instanceof Error ? err.message : "An unexpected telemetry error occurred.";
      setError(message);
      console.error("[OAuth Integration Hook Status Failure]:", err);
    } finally {
      if (isMountedRef.current) {
        setIsLoading(false);
      }
    }
  }, []);

  /**
   * Authenticated Authorization Handshake Intitator
   */
  const initiateOAuth = useCallback(async (provider: OAuthProvider) => {
    if (!isMountedRef.current) return;
    setProviderLoading(provider, true);
    setError(null);

    try {
      // Pull user identity safely down from cookie store session parameters out-of-band via lightweight supabase client
      const supabase = createClient(
        process.env.NEXT_PUBLIC_SUPABASE_URL!,
        process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY!
      );
      
      const { data: { user }, error: sessionError } = await supabase.auth.getUser();
      if (sessionError || !user?.id) {
        throw new Error("Local session context verification failed. Access blocked.");
      }

      const response = await fetch("/api/auth/oauth/authorize", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ 
          provider: provider.toLowerCase(),
          userId: user.id 
        }),
      });

      if (!response.ok) {
        const errorFrame = await response.json().catch(() => ({}));
        throw new Error(errorFrame.message || "Failed to acquire signed authorization targets.");
      }

      const data = await response.json();

      // Trigger location redirection straight out to third party resource auth endpoints
      if (data.url) {
        window.location.href = data.url;
      } else {
        throw new Error("Ingestion node dropped valid authorization URL vectors.");
      }
    } catch (err) {
      if (!isMountedRef.current) return;
      const message = err instanceof Error ? err.message : "Failed to safely mount authorization gate.";
      setError(message);
      console.error(`[OAuth Integration Hook Initiation Error for ${provider}]:`, err);
      setProviderLoading(provider, false); // Only kill loading on failure; success is handled by redirect
    }
  }, [setProviderLoading]);

  /**
   * Destructive Integration Disconnect Pipeline
   */
  const disconnectOAuth = useCallback(async (provider: OAuthProvider) => {
    if (!isMountedRef.current) return;
    setProviderLoading(provider, true);
    setError(null);

    try {
      const response = await fetch("/api/auth/oauth/disconnect", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ provider: provider.toLowerCase() }),
      });

      if (!response.ok) {
        const errorFrame = await response.json().catch(() => ({}));
        throw new Error(errorFrame.message || `Disconnection rejected by target cluster endpoint.`);
      }

      // Synchronize database records back into UI layout loops
      await fetchStatuses();
    } catch (err) {
      if (!isMountedRef.current) return;
      const message = err instanceof Error ? err.message : "Purge transaction dropped mid-handshake.";
      setError(message);
      console.error(`[OAuth Integration Hook Disconnect Error for ${provider}]:`, err);
    } finally {
      if (isMountedRef.current) {
        setProviderLoading(provider, false);
      }
    }
  }, [fetchStatuses, setProviderLoading]);

  // Synchronize status charts on mounting lifecycle ticks
  useEffect(() => {
    fetchStatuses();
  }, [fetchStatuses]);

  return {
    statuses,
    isLoading,
    actionLoading, // Exposed to individually append loading states onto matching cards
    error,
    initiateOAuth,
    disconnectOAuth,
    refetchStatuses: fetchStatuses,
    providers: OAUTH_PROVIDERS,
  };
}
