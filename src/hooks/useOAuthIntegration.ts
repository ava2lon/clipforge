/**
 * Hook for managing OAuth integrations
 */

'use client';

import { useState, useEffect, useCallback } from 'react';
import { OAuthIntegrationStatus } from '@/types/oauth';

const OAUTH_PROVIDERS = ['tiktok', 'youtube', 'instagram', 'facebook'] as const;

export function useOAuthIntegration() {
  const [statuses, setStatuses] = useState<Record<string, OAuthIntegrationStatus>>({});
  const [isLoading, setIsLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  // Fetch integration statuses
  const fetchStatuses = useCallback(async () => {
    setIsLoading(true);
    setError(null);

    try {
      const response = await fetch('/api/auth/oauth/status');

      if (!response.ok) {
        throw new Error('Failed to fetch OAuth status');
      }

      const data = await response.json();
      setStatuses(data.integrations || {});
    } catch (err) {
      const message = err instanceof Error ? err.message : 'Unknown error';
      setError(message);
      console.error('Failed to fetch OAuth statuses:', err);
    } finally {
      setIsLoading(false);
    }
  }, []);

  // Initiate OAuth flow
  const initiateOAuth = useCallback(async (provider: string) => {
    try {
      const response = await fetch('/api/auth/oauth/authorize', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ provider }),
      });

      if (!response.ok) {
        throw new Error('Failed to initiate OAuth flow');
      }

      const { url } = await response.json();

      // Redirect to OAuth provider
      if (url) {
        window.location.href = url;
      }
    } catch (err) {
      const message = err instanceof Error ? err.message : 'Unknown error';
      setError(message);
      console.error('Failed to initiate OAuth:', err);
    }
  }, []);

  // Disconnect OAuth integration
  const disconnectOAuth = useCallback(async (provider: string) => {
    try {
      const response = await fetch('/api/auth/oauth/disconnect', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ provider }),
      });

      if (!response.ok) {
        throw new Error('Failed to disconnect');
      }

      // Refetch statuses to update UI
      await fetchStatuses();
    } catch (err) {
      const message = err instanceof Error ? err.message : 'Unknown error';
      setError(message);
      console.error('Failed to disconnect OAuth:', err);
    }
  }, [fetchStatuses]);

  // Fetch statuses on mount
  useEffect(() => {
    fetchStatuses();
  }, [fetchStatuses]);

  return {
    statuses,
    isLoading,
    error,
    initiateOAuth,
    disconnectOAuth,
    refetchStatuses: fetchStatuses,
    providers: OAUTH_PROVIDERS,
  };
}
