import { Card, CardContent, CardHeader, CardTitle, CardDescription } from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";
import { Cpu, HardDriveUpload, Layers, Activity, Sparkles, Wand2 } from "lucide-react";

interface PipelineFeature {
  title: string;
  description: string;
  icon: React.ComponentType<{ className?: string }>;
  runtimeEnvironment: "Edge" | "Stateless Cluster" | "GPU Node";
}

const mockPipelineFeatures: PipelineFeature[] = [
  {
    title: "Concurrent Video Ingestion Gateway",
    description: "Multi-part direct cloud streaming buffers raw source assets through stateless memory lines, bypassing file size disk write blocks.",
    icon: HardDriveUpload,
    runtimeEnvironment: "Edge"
  },
  {
    title: "Faster-Whisper Transcription Synchronization",
    description: "Processes audio frequencies through lightweight transcription arrays to extract character-level timing matrices.",
    icon: Cpu,
    runtimeEnvironment: "GPU Node"
  },
  {
    title: "Multi-Agent Virality Semantic Evaluation",
    description: "Dispatches LLM parsing nodes to run algorithmic evaluations on sentence hooks, semantic shifts, and retention structures.",
    icon: Layers,
    runtimeEnvironment: "Stateless Cluster"
  },
  {
    title: "Kinetic Captions & Subtitle Render Mesh",
    description: "Injects dynamic tracking keyframes and auto-aligned emojis directly into multi-layered video rendering timelines.",
    icon: Sparkles,
    runtimeEnvironment: "GPU Node"
  },
  {
    title: "Stateless Parallel FFmpeg Export Blocks",
    description: "Deploys containerized FFmpeg workers across processing nodes to encode 9:16 MP4 short-form clips simultaneously.",
    icon: Activity,
    runtimeEnvironment: "Stateless Cluster" // FIX: Injected required property constraint to pass validation
  },
  {
    title: "Automated Webhook Distribution Array",
    description: "Dispatches finished media objects through secure pipeline webhooks directly to registered third-party endpoints.",
    icon: Wand2,
    runtimeEnvironment: "Stateless Cluster"
  }
];

const environmentColorMap = {
  "Edge": "bg-cyan-500/10 text-cyan-400 border-cyan-500/20",
  "GPU Node": "bg-emerald-500/10 text-emerald-400 border-emerald-500/20",
  "Stateless Cluster": "bg-purple-500/10 text-purple-400 border-purple-500/20"
};

export const metadata = {
  title: "Core Video Processing Architecture | ClipForge Features",
  description: "A detailed map of distributed ingestion, multi-agent AI semantic scoring, and stateless parallel FFmpeg vertical rendering lines.",
};

export default function FeaturesPage() {
  return (
    <div className="min-h-screen bg-neutral-950 text-neutral-200 antialiased selection:bg-emerald-500/20 selection:text-emerald-400">
      <main className="mx-auto max-w-5xl px-4 py-20 sm:px-6 lg:px-8 space-y-12">
        
        {/* Feature Map Systemic Header */}
        <div className="flex flex-col gap-3 max-w-3xl border-b border-neutral-900 pb-10">
          <div className="flex items-center gap-2 text-emerald-400 font-mono text-xs font-bold uppercase tracking-widest">
            <Activity className="h-4 w-4" />
            <span>Operational Architecture Map</span>
          </div>
          <h1 className="text-3xl sm:text-4xl font-black uppercase font-mono tracking-tight text-neutral-100">
            ClipForge Feature Matrix
          </h1>
          <p className="text-sm sm:text-base font-medium text-neutral-400 leading-relaxed">
            Deconstruct the background processing infrastructure powering our automated 9:16 short-form video generation workspace.
          </p>
        </div>

        {/* Feature Matrix Dynamic Stream Grid */}
        <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
          {mockPipelineFeatures.map((feature, index) => {
            const IconComponent = feature.icon;
            // Pad step index securely to isolate double-digit design clipping
            const sequentialIndex = String(index + 1).padStart(2, "0");

            return (
              <Card 
                key={feature.title} 
                className="bg-neutral-950/40 border-neutral-800 backdrop-blur-sm flex flex-col justify-between group hover:border-neutral-700 transition-all duration-300 shadow-xl"
              >
                <CardHeader className="p-5 pb-3 space-y-4">
                  <div className="flex items-center justify-between">
                    <div className="p-2 rounded-lg bg-neutral-900 border border-neutral-800 text-neutral-400 group-hover:text-emerald-400 transition-colors shadow-inner">
                      <IconComponent className="h-4 w-4 shrink-0" />
                    </div>
                    <span className="font-mono text-xs font-bold text-neutral-600 group-hover:text-neutral-400 transition-colors">
                      STG-{sequentialIndex}
                    </span>
                  </div>

                  <CardTitle className="text-sm font-bold font-mono uppercase tracking-tight text-neutral-200 leading-snug">
                    {feature.title}
                  </CardTitle>
                </CardHeader>

                <CardContent className="p-5 pt-0 space-y-4 flex-grow flex flex-col justify-between">
                  <CardDescription className="text-xs text-neutral-400 font-medium leading-relaxed">
                    {feature.description}
                  </CardDescription>

                  <div className="border-t border-neutral-900/60 pt-3 flex items-center justify-between">
                    <span className="text-[10px] font-mono text-neutral-500 font-bold uppercase tracking-wider">
                      Target Environment:
                    </span>
                    <Badge variant="outline" className={`text-[9px] font-mono font-bold tracking-wider rounded px-1.5 py-0.5 ${environmentColorMap[feature.runtimeEnvironment]}`}>
                      {feature.runtimeEnvironment}
                    </Badge>
                  </div>
                </CardContent>
              </Card>
            );
          })}
        </div>

      </main>
    </div>
  );
}
