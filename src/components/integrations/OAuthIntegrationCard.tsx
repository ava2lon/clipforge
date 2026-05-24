'use client';

import { useState } from 'react';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import { Badge } from '@/components/ui/badge';
import { Loader2 } from 'lucide-react';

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

  const handleConnect = async () => {
    setIsLoading(true);
    try {
      await onConnect();
    } finally {
      setIsLoading(false);
    }
  };

  const handleDisconnect = async () => {
    setIsLoading(true);
    try {
      await onDisconnect();
    } finally {
      setIsLoading(false);
    }
  };

  return (
    <Card>
      <CardHeader>
        <div className="flex items-center justify-between">
          <div className="flex items-center gap-3">
            <div className="text-2xl">{icon}</div>
            <div>
              <CardTitle className="capitalize">{provider}</CardTitle>
              <CardDescription>{description}</CardDescription>
            </div>
          </div>
          {isConnected && (
            <Badge variant="default" className="bg-green-600">
              Connected
            </Badge>
          )}
        </div>
      </CardHeader>
      <CardContent>
        {isConnected && username && (
          <div className="mb-4 text-sm text-muted-foreground">
            Connected as: <span className="font-semibold text-foreground">@{username}</span>
          </div>
        )}
        <Button
          onClick={isConnected ? handleDisconnect : handleConnect}
          variant={isConnected ? 'destructive' : 'default'}
          disabled={isLoading}
          className="w-full"
        >
          {isLoading && <Loader2 className="mr-2 h-4 w-4 animate-spin" />}
          {isConnected ? 'Disconnect' : 'Connect'}
        </Button>
      </CardContent>
    </Card>
  );
}
