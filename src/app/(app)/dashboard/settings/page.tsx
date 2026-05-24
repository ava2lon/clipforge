"use client";

import { useState } from "react";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle, CardDescription } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { OAuthIntegrationCard } from "@/components/integrations/OAuthIntegrationCard";
import { Settings, Shield, Share2, Save, KeyRound } from "lucide-react";

export default function SettingsPage() {
  const [workspaceName, setWorkspaceName] = useState("ClipForge Studio Node");
  const [isUpdating, setIsUpdating] = useState(false);

  const handleUpdateWorkspace = async (e: React.FormEvent) => {
    e.preventDefault();
    setIsUpdating(true);
    // Explicit latency simulation to capture saving animations inside the dashboard frame
    await new Promise((resolve) => setTimeout(resolve, 800));
    setIsUpdating(false);
  };

  // Explicit handlers matching the strict contract signature required by your integration cards
  const handleConnectProvider = async (provider: string) => {
    console.log(`Initializing OAuth secure gateway loop for: ${provider}`);
  };

  const handleDisconnectProvider = async (provider: string) => {
    console.log(`Terminating access credentials hook for: ${provider}`);
  };

  return (
    <div className="space-y-6">
      {/* Contextual Header Metadata Group */}
      <div className="flex flex-col gap-1 px-1">
        <h2 className="text-xl font-black uppercase font-mono tracking-tight text-neutral-100">
          Engine Configuration
        </h2>
        <p className="text-xs font-medium text-neutral-400">
          Tune pipeline variables, auditable security enforcement flags, and third-party publishing webhook handshakes.
        </p>
      </div>

      <Tabs defaultValue="workspace" className="w-full space-y-4">
        {/* Strictly Calibrated Monolithic Navigation Trigger Grid */}
        <TabsList className="bg-neutral-950 border border-neutral-900 p-1 rounded-xl w-full sm:w-fit grid grid-cols-3 gap-1 h-auto">
          <TabsTrigger 
            value="workspace" 
            className="text-xs font-mono font-bold uppercase tracking-tight py-2 px-4 rounded-lg data-[state=active]:bg-neutral-900 data-[state=active]:text-emerald-400 border border-transparent data-[state=active]:border-neutral-800 transition-all"
          >
            <Settings className="h-3.5 w-3.5 mr-2 inline" /> Workspace
          </TabsTrigger>
          <TabsTrigger 
            value="security" 
            className="text-xs font-mono font-bold uppercase tracking-tight py-2 px-4 rounded-lg data-[state=active]:bg-neutral-900 data-[state=active]:text-emerald-400 border border-transparent data-[state=active]:border-neutral-800 transition-all"
          >
            <Shield className="h-3.5 w-3.5 mr-2 inline" /> Security
          </TabsTrigger>
          <TabsTrigger 
            value="integrations" 
            className="text-xs font-mono font-bold uppercase tracking-tight py-2 px-4 rounded-lg data-[state=active]:bg-neutral-900 data-[state=active]:text-emerald-400 border border-transparent data-[state=active]:border-neutral-800 transition-all"
          >
            <Share2 className="h-3.5 w-3.5 mr-2 inline" /> Webhook Links
          </TabsTrigger>
        </TabsList>

        {/* Workspace Profile Management Pane */}
        <TabsContent value="workspace" className="outline-none">
          <Card className="bg-neutral-950/40 border-neutral-800 backdrop-blur-sm shadow-xl">
            <CardHeader className="p-6 border-b border-neutral-900 bg-neutral-900/10">
              <CardTitle className="text-sm font-bold uppercase font-mono tracking-tight text-neutral-200">
                Workspace Profile Context
              </CardTitle>
              <CardDescription className="text-xs font-medium text-neutral-500 mt-1">
                Configure administrative descriptive references utilized globally inside clip manifest metadata headers.
              </CardDescription>
            </CardHeader>
            <CardContent className="p-6">
              <form onSubmit={handleUpdateWorkspace} className="grid max-w-xl gap-5">
                <div className="grid gap-2">
                  <Label htmlFor="name" className="text-xs font-mono font-bold text-neutral-400 uppercase tracking-wider">
                    Operational Engine Namespace
                  </Label>
                  <Input 
                    id="name" 
                    value={workspaceName} 
                    onChange={(e) => setWorkspaceName(e.target.value)}
                    className="border-neutral-800 bg-neutral-950/60 focus-visible:ring-emerald-500/30 text-neutral-200 font-medium text-sm h-10"
                  />
                </div>
                <Button 
                  type="submit"
                  disabled={isUpdating}
                  className="w-fit bg-emerald-500 hover:bg-emerald-600 text-neutral-950 font-bold text-xs h-9 px-4 transition-colors tracking-tight flex items-center gap-1.5 shadow-sm shadow-emerald-500/10"
                >
                  <Save className="h-3.5 w-3.5 stroke-[2.5]" />
                  <span>{isUpdating ? "Committing Shifts..." : "Save Configuration changes"}</span>
                </Button>
              </form>
            </CardContent>
          </Card>
        </TabsContent>

        {/* Infrastructure Security Auditing Pane */}
        <TabsContent value="security" className="outline-none">
          <Card className="bg-neutral-950/40 border-neutral-800 backdrop-blur-sm shadow-xl">
            <CardHeader className="p-6 border-b border-neutral-900 bg-neutral-900/10">
              <CardTitle className="text-sm font-bold uppercase font-mono tracking-tight text-neutral-200">
                Enterprise Infrastructure Controls
              </CardTitle>
              <CardDescription className="text-xs font-medium text-neutral-500 mt-1">
                Real-time active verification states enforcing systemic access isolation across core worker cells.
              </CardDescription>
            </CardHeader>
            <CardContent className="p-6 grid gap-3 font-mono text-xs">
              {[
                { name: "Global Rate Limiting", policy: "429 Layer Active" },
                { name: "Cryptographic Signed AWS S3 URLs", policy: "AES-256 Block" },
                { name: "Asymmetric JWT Authentication Hooks", policy: "RS256 Signature" },
                { name: "Binary Stream Upload Validation", policy: "MIME Checked" },
                { name: "Stateless FFmpeg Core Sandboxing", policy: "gVisor Enforced" }
              ].map((item) => (
                <div key={item.name} className="flex items-center justify-between rounded-xl border border-neutral-900 bg-neutral-950/60 p-4 transition-colors hover:border-neutral-800">
                  <div className="flex items-center gap-3">
                    <KeyRound className="h-3.5 w-3.5 text-neutral-500" />
                    <span className="text-neutral-300 font-semibold">{item.name}</span>
                  </div>
                  <div className="flex items-center gap-2">
                    <span className="text-[10px] text-neutral-500 font-medium font-sans">{item.policy}</span>
                    <Badge variant="accent" className="bg-emerald-500/10 text-emerald-400 border border-emerald-500/20 text-[9px] font-bold uppercase tracking-wider">
                      Secured
                    </Badge>
                  </div>
                </div>
              ))}
            </CardContent>
          </Card>
        </TabsContent>

        {/* Dynamic Integration Handoff Grid Pane */}
        <TabsContent value="integrations" className="outline-none">
          <div className="grid gap-4 sm:grid-cols-2">
            <OAuthIntegrationCard
              provider="tiktok"
              icon={<Share2 />}
              description="Dispatch rendered 9:16 vertical MP4 binaries directly into user publisher feeds."
              isConnected={true}
              username={workspaceName.toLowerCase().replace(/\s+/g, "-")}
              onConnect={() => handleConnectProvider("tiktok")}
              onDisconnect={() => handleDisconnectProvider("tiktok")}
            />
            <OAuthIntegrationCard
              provider="youtube"
              icon={<Share2 />}
              description="Ingest long video streams and export high-scoring dynamic shorts to target channels."
              isConnected={false}
              onConnect={() => handleConnectProvider("youtube")}
              onDisconnect={() => handleDisconnectProvider("youtube")}
            />
            <OAuthIntegrationCard
              provider="instagram"
              icon={<Share2 />}
              description="Synchronize short-form cuts straight into platform media asset pools."
              isConnected={false}
              onConnect={() => handleConnectProvider("instagram")}
              onDisconnect={() => handleDisconnectProvider("instagram")}
            />
            <OAuthIntegrationCard
              provider="facebook"
              icon={<Share2 />}
              description="Automated clip scheduling pipelines mapping straight into target pages."
              isConnected={false}
              onConnect={() => handleConnectProvider("facebook")}
              onDisconnect={() => handleDisconnectProvider("facebook")}
            />
          </div>
        </TabsContent>
      </Tabs>
    </div>
  );
}
