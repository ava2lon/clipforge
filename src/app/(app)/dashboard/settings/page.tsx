"use client";

import { useEffect, useState } from "react";
import { Badge } from "@/components/ui/badge";
import {
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from "@/components/ui/card";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { Share2, Settings } from "lucide-react";

const PROVIDERS = [
  { id: "tiktok", name: "TikTok", detail: "TikTok Content Posting API" },
  { id: "youtube", name: "YouTube", detail: "YouTube Data API" },
  { id: "instagram", name: "Instagram", detail: "Instagram Graph API" },
  { id: "facebook", name: "Facebook", detail: "Facebook Pages API" },
] as const;

type ProviderId = (typeof PROVIDERS)[number]["id"];
type ProviderStatus = {
  isConnected: boolean;
  connectedSince: string | null;
  username: string | null;
  expiresInSeconds: number | null;
  isExpired: boolean;
};
type StatusMap = Record<ProviderId, ProviderStatus>;

export default function SettingsPage() {
  const [statuses, setStatuses] = useState<StatusMap | null>(null);
  const [statusError, setStatusError] = useState<string | null>(null);

  useEffect(() => {
    const controller = new AbortController();

    async function loadStatuses() {
      try {
        const response = await fetch("/api/auth/oauth/status", {
          method: "GET",
          cache: "no-store",
          signal: controller.signal,
          headers: { Accept: "application/json" },
        });
        const payload = await response.json();

        if (!response.ok || !payload.success) {
          throw new Error(payload.message || "Publishing connection status is unavailable.");
        }

        setStatuses(payload.integrations as StatusMap);
        setStatusError(null);
      } catch (error) {
        if (controller.signal.aborted) return;
        setStatusError(
          error instanceof Error
            ? error.message
            : "Could not verify publishing connection status.",
        );
      }
    }

    void loadStatuses();
    return () => controller.abort();
  }, []);

  return (
    <div className="space-y-6">
      <header className="space-y-1 px-1">
        <h2 className="text-xl font-black uppercase font-mono tracking-tight text-neutral-100">
          Workspace Settings
        </h2>
        <p className="text-xs font-medium text-neutral-400">
          Workspace configuration and verified publishing connection records.
        </p>
      </header>

      <Tabs defaultValue="workspace" className="w-full space-y-4">
        <TabsList className="grid h-auto w-full grid-cols-2 gap-1 rounded-xl border border-neutral-900 bg-neutral-950 p-1 sm:w-fit">
          <TabsTrigger value="workspace" className="px-4 py-2 text-xs font-mono font-bold uppercase">
            <Settings className="mr-2 inline h-3.5 w-3.5" /> Workspace
          </TabsTrigger>
          <TabsTrigger value="publishing" className="px-4 py-2 text-xs font-mono font-bold uppercase">
            <Share2 className="mr-2 inline h-3.5 w-3.5" /> Publishing
          </TabsTrigger>
        </TabsList>

        <TabsContent value="workspace">
          <Card className="border-neutral-800 bg-neutral-950/40">
            <CardHeader>
              <CardTitle className="text-sm font-mono uppercase text-neutral-200">
                Workspace profile
              </CardTitle>
              <CardDescription className="text-xs text-neutral-500">
                Workspace-level profile editing will be added with the Brand Kit data model.
              </CardDescription>
            </CardHeader>
            <CardContent className="text-xs leading-relaxed text-neutral-400">
              No unsaved or simulated settings are shown here. Brand identity, reusable templates,
              and licensed font preferences will be managed in the dedicated Brand Kit workspace.
            </CardContent>
          </Card>
        </TabsContent>

        <TabsContent value="publishing">
          <div className="mb-4 rounded-xl border border-amber-500/20 bg-amber-500/5 p-4">
            <p className="text-xs font-semibold text-amber-300">Publishing actions are not enabled yet</p>
            <p className="mt-1 text-xs leading-relaxed text-neutral-400">
              This view reports stored connection records only. Provider authorization, token refresh,
              publishing, scheduling, and remote revocation remain disabled until each provider flow
              is implemented and verified. A stored record does not prove that a provider token is valid.
            </p>
          </div>

          {statusError ? (
            <Card className="border-red-500/20 bg-red-500/5">
              <CardContent className="p-5 text-xs text-red-300">{statusError}</CardContent>
            </Card>
          ) : (
            <div className="grid gap-4 sm:grid-cols-2">
              {PROVIDERS.map((provider) => {
                const status = statuses?.[provider.id];
                return (
                  <Card key={provider.id} className="border-neutral-800 bg-neutral-950/40">
                    <CardHeader className="pb-3">
                      <div className="flex items-center justify-between gap-3">
                        <CardTitle className="text-sm font-bold text-neutral-200">
                          {provider.name}
                        </CardTitle>
                        <Badge
                          variant="outline"
                          className={
                            !statuses
                              ? "border-neutral-700 text-neutral-400"
                              : status?.isConnected
                                ? status.isExpired
                                  ? "border-amber-500/30 text-amber-300"
                                  : "border-emerald-500/30 text-emerald-300"
                                : "border-neutral-700 text-neutral-400"
                          }
                        >
                          {!statuses
                            ? "Checking"
                            : status?.isConnected
                              ? status.isExpired
                                ? "Expired record"
                                : "Record found"
                              : "No record"}
                        </Badge>
                      </div>
                      <CardDescription className="text-xs text-neutral-500">
                        {provider.detail}
                      </CardDescription>
                    </CardHeader>
                    <CardContent className="text-xs text-neutral-400">
                      {status?.isConnected ? (
                        <div className="space-y-1">
                          <p>Account: {status.username || "Name not provided"}</p>
                          <p>
                            Record created:{" "}
                            {status.connectedSince
                              ? new Date(status.connectedSince).toLocaleString()
                              : "Unknown"}
                          </p>
                        </div>
                      ) : (
                        <p>
                          {statuses
                            ? "No connection record is available for this account."
                            : "Loading connection status…"}
                        </p>
                      )}
                    </CardContent>
                  </Card>
                );
              })}
            </div>
          )}
        </TabsContent>
      </Tabs>
    </div>
  );
}
