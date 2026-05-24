import Link from "next/link";
import { Card, CardContent, CardHeader, CardTitle, CardDescription } from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";
import { Terminal, Database, Cpu, ShieldCheck, ArrowRight, Code } from "lucide-react";

interface DocSection {
  title: string;
  description: string;
  icon: React.ComponentType<{ className?: string }>;
  badge?: string;
  steps: string[];
}

const docSections: DocSection[] = [
  {
    title: "Authentication & Data Tier",
    description: "Secure your client-side boundaries and link state engines to your transactional database layers.",
    icon: Database,
    badge: "Supabase + Next.js",
    steps: [
      "Configure asymmetric JWT verification middlewares inside Next.js edge environments.",
      "Initialize PostgreSQL Row Level Security (RLS) matrices to isolate user storage buckets.",
      "Generate time-bound, cryptographically signed AWS S3 storage target wrappers for raw ingestion objects."
    ]
  },
  {
    title: "Orchestration Gateway",
    description: "Manage asynchronous ingest pipelines, resource scheduling trackers, and active payload processing queues.",
    icon: Terminal,
    badge: "FastAPI + Redis",
    steps: [
      "Expose strict Pydantic endpoint contracts to parse chunked file uploading payloads.",
      "Dispatch task signals to distributed Redis message queues using predictable FIFO data keys.",
      "Implement multi-agent webhook array notifications to broadcast asynchronous state processing failures."
    ]
  },
  {
    title: "Stateless Render Network",
    description: "Scale high-throughput audio transcription processors, transcription sync scripts, and compilation containers.",
    icon: Cpu,
    badge: "FFmpeg + Whisper Clusters",
    steps: [
      "Instantiate dynamic Faster-Whisper transformer pipelines to map precise transcription layouts.",
      "Inject kinetic styling scripts and auto-emoji alignment frames directly into timelines.",
      "Scale ephemeral, stateless FFmpeg rendering instances locked within isolated task execution contexts."
    ]
  }
];

export const metadata = {
  title: "Developer Architecture Documentation | ClipForge Docs",
  description: "Technical references for linking distributed Next.js client layers, FastAPI orchestration queues, and stateless compute frames.",
};

export default function DocsPage() {
  return (
    <div className="min-h-screen bg-neutral-950 text-neutral-200 antialiased selection:bg-emerald-500/20 selection:text-emerald-400">
      <main className="mx-auto max-w-5xl px-4 py-20 sm:px-6 lg:px-8 space-y-12">
        
        {/* Core Architecture Documentation Header */}
        <div className="flex flex-col gap-3 max-w-3xl border-b border-neutral-900 pb-10">
          <div className="flex items-center gap-2 text-emerald-400 font-mono text-xs font-bold uppercase tracking-widest">
            <Code className="h-4 w-4" />
            <span>Technical Reference Manual</span>
          </div>
          <h1 className="text-3xl sm:text-4xl font-black uppercase font-mono tracking-tight text-neutral-100">
            ClipForge Core Engine Documentation
          </h1>
          <p className="text-sm sm:text-base font-medium text-neutral-400 leading-relaxed">
            Deconstruct production workflows, coordinate stateless task queues across your local machine or remote nodes, and build high-efficiency multi-agent automation loops.
          </p>
        </div>

        {/* Structured Technical Specifications Grid Layout */}
        <div className="space-y-6">
          {docSections.map((section) => {
            const IconComponent = section.icon;
            return (
              <Card 
                key={section.title} 
                className="bg-neutral-950/40 border-neutral-800 backdrop-blur-sm shadow-xl transition-all duration-300 hover:border-neutral-700"
              >
                <CardHeader className="p-6 border-b border-neutral-900 bg-neutral-900/10 flex flex-col sm:flex-row sm:items-start sm:justify-between gap-4">
                  <div className="space-y-1.5">
                    <div className="flex flex-wrap items-center gap-2.5">
                      <div className="p-1.5 rounded-md bg-neutral-900 border border-neutral-800 text-emerald-400">
                        <IconComponent className="h-4 w-4 shrink-0" />
                      </div>
                      <CardTitle className="text-base font-bold font-mono uppercase tracking-tight text-neutral-200">
                        {section.title}
                      </CardTitle>
                    </div>
                    <CardDescription className="text-xs text-neutral-400 font-medium leading-relaxed max-w-2xl">
                      {section.description}
                    </CardDescription>
                  </div>
                  
                  {section.badge && (
                    <Badge variant="outline" className="text-[10px] font-mono font-bold uppercase tracking-wider bg-neutral-900 border-neutral-800 text-neutral-400 px-2.5 py-1 shrink-0 rounded">
                      {section.badge}
                    </Badge>
                  )}
                </CardHeader>

                <CardContent className="p-6">
                  <ul className="space-y-3.5">
                    {section.steps.map((step, idx) => (
                      <li key={idx} className="flex items-start gap-3 text-xs text-neutral-300 font-medium leading-relaxed">
                        <div className="flex h-5 w-5 shrink-0 items-center justify-center rounded-md bg-neutral-900 border border-neutral-800 font-mono text-[10px] font-bold text-neutral-500">
                          {idx + 1}
                        </div>
                        <span className="pt-0.5">{step}</span>
                      </li>
                    ))}
                  </ul>
                </CardContent>
              </Card>
            );
          })}
        </div>

        {/* Quick Links Footer Block */}
        <div className="flex flex-col sm:flex-row items-center justify-between gap-4 p-5 rounded-xl border border-neutral-900 bg-neutral-950/20 max-w-5xl">
          <div className="flex items-center gap-3">
            <div className="p-2 rounded-lg bg-emerald-500/10 text-emerald-400 border border-emerald-500/20">
              <ShieldCheck className="h-4 w-4" />
            </div>
            <div className="flex flex-col">
              <span className="text-xs font-bold text-neutral-200 font-mono uppercase">API Reference Index</span>
              <span className="text-[11px] text-neutral-500 font-medium">Review standardized JSON structures, webhook arrays, and status schema codes.</span>
            </div>
          </div>
          <Link 
            href="/docs/api" 
            className="flex items-center gap-1.5 text-xs font-mono font-bold text-emerald-400 hover:text-emerald-300 transition-colors bg-neutral-900 border border-neutral-800 px-3 py-2 rounded-lg group shadow-inner self-stretch sm:self-auto justify-center"
          >
            <span>Inspect Schemas</span>
            <ArrowRight className="h-3.5 w-3.5 transition-transform group-hover:translate-x-0.5" />
          </Link>
        </div>

      </main>
    </div>
  );
}
