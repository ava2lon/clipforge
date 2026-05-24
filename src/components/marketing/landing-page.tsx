"use client";

import Link from "next/link";
import { ArrowRight, BadgeCheck, Captions, TrendingUp, Film, Layers, Sparkles, UploadCloud, Wand2, Activity } from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle, CardDescription } from "@/components/ui/card";
import { Logo } from "@/components/brand/logo";

const features = [
  { icon: Wand2, title: "AI Clipping Engine", body: "Isolates narrative hooks, shifts in tension, and psychological retention nodes entirely automatically via algorithmic frame scans." },
  { icon: Captions, title: "Dynamic Kinetic Captions", body: "Generates high-engagement short-form style subtitles with precise microsecond word syncing and semantic emoji clustering." },
  { icon: TrendingUp, title: "Virality Scoring Matrices", body: "Ranks output metrics based on raw initial hook performance, content pacing density, and retention drop-off analytics." },
  { icon: UploadCloud, title: "Distributed Batch Workers", body: "Ingests local binaries or remote streams via stateless infrastructure workers, rendering high-frame video pipelines asynchronously." },
  { icon: Layers, title: "Multi-Platform Safe Crops", body: "Generates 9:16 vertical, 16:9 widescreen, and 1:1 square master frames ready for deployment across any social platform network pipeline." }
];

export function LandingPage() {
  return (
    <div className="min-h-screen bg-neutral-950 text-neutral-100 selection:bg-emerald-500/30 selection:text-emerald-300">
      {/* Structural Navigation Context Anchor Header */}
      <header className="mx-auto flex max-w-7xl items-center justify-between px-4 py-5 sm:px-6 lg:px-8 border-b border-neutral-900 bg-neutral-950/80 backdrop-blur-md sticky top-0 z-50">
        <Logo />
        <nav className="hidden items-center gap-8 text-xs font-semibold uppercase tracking-wider text-neutral-400 md:flex">
          <Link href="/features" className="hover:text-emerald-400 transition-colors">Features</Link>
          <Link href="/pricing" className="hover:text-emerald-400 transition-colors">Pricing</Link>
          <Link href="/docs" className="hover:text-emerald-400 transition-colors">Documentation</Link>
          <Link href="/blog" className="hover:text-emerald-400 transition-colors">System Changelogs</Link>
        </nav>
        <Button asChild size="sm" className="bg-emerald-500 hover:bg-emerald-600 text-neutral-950 font-bold transition-colors">
          <Link href="/register">Launch Console</Link>
        </Button>
      </header>

      {/* Hero Ingestion Banner Canvas Frame */}
      <section className="relative min-h-[calc(100vh-82px)] overflow-hidden bg-[radial-gradient(ellipse_at_top_right,_var(--tw-gradient-stops))] from-emerald-950/20 via-neutral-950 to-neutral-950 flex items-center">
        {/* Decorative Grid Line Matrix Layer Overlay */}
        <div className="absolute inset-0 bg-[linear-gradient(to_right,#171717_1px,transparent_1px),linear-gradient(to_bottom,#171717_1px,transparent_1px)] bg-[size:4rem_4rem] [mask-image:radial-gradient(ellipse_60%_50%_at_50%_0%,#000_70%,transparent_100%)] opacity-20 pointer-events-none" />

        <div className="mx-auto max-w-7xl px-4 py-16 sm:px-6 lg:px-8 relative z-10 w-full">
          <div className="max-w-4xl space-y-6">
            <Badge variant="accent" className="w-fit font-mono tracking-wider uppercase text-[10px]">
              Distributed Engine: Faster-Whisper + Core FFmpeg Pipelines Running Active
            </Badge>
            <h1 className="text-balance text-5xl font-black tracking-tight sm:text-6xl lg:text-8xl bg-gradient-to-b from-neutral-50 to-neutral-400 bg-clip-text text-transparent leading-[1.1]">
              Transform Long Videos Into High-Retention Shorts.
            </h1>
            <p className="max-w-2xl text-base sm:text-lg leading-relaxed text-neutral-400 font-medium">
              Automate short-form production pipelines. Feed single long-form video binaries into stateless compute clusters to yield fully clipped, scored, captioned vertical short assets.
            </p>
            
            <div className="pt-4 flex flex-col gap-3 sm:flex-row">
              <Button asChild size="lg" className="bg-emerald-500 hover:bg-emerald-600 text-neutral-950 font-bold px-8 shadow-lg shadow-emerald-500/10 transition-all group">
                <Link href="/register" className="flex items-center gap-2">
                  Start Free Ingestion <ArrowRight className="h-4 w-4 group-hover:translate-x-1 transition-transform" />
                </Link>
              </Button>
              <Button asChild size="lg" variant="outline" className="border-neutral-800 bg-neutral-900/40 hover:bg-neutral-900 font-semibold text-neutral-200">
                <Link href="/dashboard">Inspect Cluster Live Demo</Link>
              </Button>
            </div>

            {/* Ingestion Pipeline Metric Blocks Grid */}
            <div className="pt-8 grid max-w-3xl grid-cols-1 sm:grid-cols-3 gap-4 text-xs font-mono">
              {[
                { val: "1.28M+", meta: "Asynchronous clips rendered across nodes" },
                { val: "4.8x", meta: "Increase in platform publishing velocity" },
                { val: "94.2%", meta: "Mean semantic virality index rating" }
              ].map((metric) => (
                <div key={metric.meta} className="rounded-xl border border-neutral-800/80 bg-neutral-950/60 p-4 shadow-sm backdrop-blur-sm flex items-start gap-3">
                  <BadgeCheck className="h-4 w-4 text-emerald-400 shrink-0 mt-0.5" />
                  <div>
                    <span className="block text-sm font-bold text-neutral-100">{metric.val}</span>
                    <span className="text-neutral-500 text-[11px] mt-0.5 block font-sans font-medium leading-normal">{metric.meta}</span>
                  </div>
                </div>
              ))}
            </div>
          </div>
        </div>
      </section>

      {/* Live Interactive Blueprint Dashboard Status Segment */}
      <section className="mx-auto -mt-24 grid max-w-7xl gap-8 px-4 pb-16 sm:px-6 lg:grid-cols-[1.1fr_0.9fr] lg:px-8 relative z-20">
        <Card className="bg-neutral-950/60 border-neutral-800 backdrop-blur-md shadow-2xl overflow-hidden flex flex-col justify-between">
          <div className="flex items-center justify-between border-b border-neutral-900 p-4 bg-neutral-900/30">
            <div className="flex items-center gap-3 min-w-0">
              <Film className="h-4 w-4 text-emerald-400 shrink-0" />
              <div className="min-w-0">
                <p className="text-sm font-bold text-neutral-200 truncate">founder-podcast-mix-ep42.mp4</p>
                <p className="text-xs text-neutral-500 font-mono flex items-center gap-1.5 mt-0.5">
                  <Activity className="h-3 w-3 text-amber-400 animate-pulse" />
                  Rendering frame clusters across regional nodes...
                </p>
              </div>
            </div>
            <Badge className="bg-emerald-500/10 border-emerald-500/20 text-emerald-400 font-mono text-[10px]">74% Transformed</Badge>
          </div>
          
          <div className="grid gap-6 p-6">
            <div className="relative aspect-[9/16] max-w-xs mx-auto w-full rounded-xl overflow-hidden border border-neutral-800 bg-[linear-gradient(160deg,#0a0a0a,#171717_45%,#022c22)] p-6 shadow-inner flex flex-col justify-between group">
              <div className="rounded-lg bg-neutral-950/80 border border-neutral-800/60 p-3 text-[10px] font-mono text-neutral-400 tracking-wider w-fit">
                ALGORITHMIC HOOK SCORE: <span className="font-bold text-emerald-400 font-sans text-xs">91%</span>
              </div>
              <div className="space-y-3">
                <div className="rounded-xl bg-white p-4 text-center text-base font-black uppercase text-neutral-950 tracking-tight leading-tight shadow-xl">
                  This is the exact metric creators miss.
                </div>
                <div className="h-1 w-24 bg-emerald-500 mx-auto rounded-full shadow-lg shadow-emerald-500/50" />
              </div>
            </div>

            <div className="grid grid-cols-3 gap-3 font-mono text-xs text-center">
              {[
                { name: "Hook Index", val: "91" },
                { name: "Emotion Vibe", val: "88" },
                { name: "Retain Scope", val: "96" }
              ].map((score) => (
                <div key={score.name} className="rounded-xl border border-neutral-900 bg-neutral-900/40 p-3">
                  <span className="block text-[10px] text-neutral-500 uppercase tracking-wider font-semibold">{score.name}</span>
                  <span className="block text-base font-bold text-neutral-200 mt-1">{score.val}</span>
                </div>
              ))}
            </div>
          </div>
        </Card>

        {/* Distributed Channel Context Target Segment Columns */}
        <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-1">
          {[
            { tag: "Long-Form Podcasts to Reels", desc: "Slices long conversations into contextual dynamic narrative clips structured perfectly around programmatic conversation shifts." },
            { tag: "Twitch Livestream Aggregator", desc: "Monitors game session velocity tracking sudden spikes in structural video amplitude or chat volume to anchor highlight zones." },
            { tag: "Corporate Webinar Extractions", desc: "Extracts summary modules from educational streams, converting technical content blocks into hyper-scannable vertical highlights." },
            { tag: "Media Agency Batch Pipelines", desc: "Automate entire workflows from bulk remote ingestion hooks to concurrent rendering frames for distributed account operations." }
          ].map((item) => (
            <Card key={item.tag} className="bg-neutral-950/40 border-neutral-800/80 p-5 flex flex-col justify-between group hover:border-neutral-700 transition-colors duration-300">
              <div>
                <BadgeCheck className="h-5 w-5 text-emerald-400 mb-3" />
                <h3 className="font-bold text-sm text-neutral-200 tracking-tight">{item.tag}</h3>
                <p className="mt-2 text-xs leading-relaxed text-neutral-400 font-medium">
                  {item.desc}
                </p>
              </div>
            </Card>
          ))}
        </div>
      </section>

      {/* Bottom Features Horizontal Linear Grid Pipeline Section */}
      <section className="mx-auto max-w-7xl px-4 py-20 sm:px-6 lg:px-8 border-t border-neutral-900">
        <div className="mb-12 flex flex-col sm:flex-row sm:items-end sm:justify-between gap-4">
          <div>
            <p className="text-[10px] font-mono uppercase tracking-[0.25em] text-emerald-400 font-bold">System Micro-Architecture Blueprint</p>
            <h2 className="mt-2 text-3xl font-black tracking-tight text-neutral-100 sm:text-4xl">
              From Ingestion Hooks to Fully Rendered Master Assets
            </h2>
          </div>
          <Sparkles className="hidden h-6 w-6 text-emerald-400 sm:block shrink-0" />
        </div>

        <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-5">
          {features.map((feature) => (
            <Card key={feature.title} className="bg-neutral-950/40 border-neutral-800/60 hover:bg-neutral-950/80 transition-all flex flex-col justify-between">
              <CardHeader className="p-5 pb-2">
                <div className="p-2 rounded-lg bg-neutral-900 border border-neutral-800 w-fit mb-3">
                  <feature.icon className="h-4 w-4 text-emerald-400" />
                </div>
                <CardTitle className="text-sm font-bold text-neutral-200 tracking-tight">{feature.title}</CardTitle>
              </CardHeader>
              <CardContent className="p-5 pt-0 text-xs leading-relaxed text-neutral-400 font-medium">
                {feature.body}
              </CardContent>
            </Card>
          ))}
        </div>
      </section>
    </div>
  );
}
