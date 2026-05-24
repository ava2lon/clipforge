'use client';

import { useState } from 'react';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import { Badge } from '@/components/ui/badge';
import { Loader2, AlertCircle } from 'lucide-react';

interface OAuthIntegrationCardProps {
  provider: 'tiktok' | 'youtube' | 'instagram' | 'facebook';
  icon: React.ReactNode;
  description: string;
  isConnected: boolean;
  username?: string;
  onConnect: () => Promise<void>;
  onDisconnect: () => Promise<void>;
}

export function OAuthIntegrationCard({
  provider,
  icon,
  description,
  isConnected,
  username,
  onConnect,
  onDisconnect,
}: OAuthIntegrationCardProps) {
  const [isLoading, setIsLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const handleAction = async (action: () => Promise<void>, errorMessage: string) => {
    if (isLoading) return;
    setIsLoading(true);
    setError(null);
    try {
      await action();
    } catch (err: any) {
      console.error(`[OAuth Engine Fault] ${provider}:`, err);
      setError(err?.message || errorMessage);
    } finally {
      setIsLoading(false);
    }
  };

  return (
    <Card className="bg-neutral-950/40 border-neutral-800 backdrop-blur-sm shadow-xl flex flex-col justify-between group hover:border-neutral-700 transition-all duration-300">
      <CardHeader className="p-5 pb-3">
        <div className="flex items-start justify-between gap-4">
          <div className="flex items-center gap-3 min-w-0">
            <div className="text-xl text-neutral-400 shrink-0 bg-neutral-900 border border-neutral-800 p-2 rounded-lg group-hover:text-emerald-400 transition-colors">
              {icon}
            </div>
            <div className="min-w-0">
              <CardTitle className="capitalize text-base font-bold text-neutral-200 tracking-tight">
                {provider}
              </CardTitle>
              <CardDescription className="text-xs text-neutral-400 font-medium mt-0.5 line-clamp-2">
                {description}
              </CardDescription>
            </div>
          </div>
          {isConnected && (
            <Badge variant="accent" className="bg-emerald-500/10 text-emerald-400 border border-emerald-500/20 text-[10px] uppercase font-mono tracking-wider shrink-0">
              Active
            </Badge>
          )}
        </div>
      </CardHeader>

      <CardContent className="p-5 pt-0 grid gap-4">
        {isConnected && username && (
          <div className="rounded-lg bg-neutral-900/40 border border-neutral-900 p-2.5 text-xs font-mono text-neutral-400 flex items-center justify-between">
            <span className="text-neutral-500">Channel Node:</span>
            <span className="font-bold text-neutral-200">@{username}</span>
          </div>
        )}

        {/* Localized Inline Exception Tracer Boundary */}
        {error && (
          <div className="rounded-lg border border-destructive/20 bg-destructive/5 p-3 flex items-start gap-2 text-xs font-mono text-destructive-foreground text-red-400 animate-in fade-in slide-in-from-top-1 duration-200">
            <AlertCircle className="h-3.5 w-3.5 shrink-0 mt-0.5" />
            <span className="leading-relaxed">{error}</span>
          </div>
        )}

        <Button
          onClick={() =>
            isConnected
              ? handleAction(onDisconnect, `Failed to terminate secure handshake link with ${provider}.`)
              : handleAction(onConnect, `Failed initialization routine on platform gateway authorization: ${provider}.`)
          }
          variant={isConnected ? 'destructive' : 'outline'}
          disabled={isLoading}
          className={`w-full font-semibold text-xs h-9 tracking-tight transition-all ${
            !isConnected && 'border-neutral-800 bg-neutral-900/20 hover:bg-neutral-900 hover:text-white'
          }`}
        >
          {isLoading ? (
            <>
              <Loader2 className="mr-2 h-3.5 w-3.5 animate-spin shrink-0" />
              <span>Syncing Lifecycle Hooks...</span>
            </>
          ) : isConnected ? (
            'Revoke Integration Access'
          ) : (
            `Authorize ${provider} Link`
          )}
        </Button>
      </CardContent>
    </Card>
  );
}
