import Link from "next/link";
import { ArrowRight, BadgeCheck, Captions, ChartNoAxesCombined, Film, Layers3, Sparkles, UploadCloud, Wand2 } from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Logo } from "@/components/brand/logo";

const features = [
  { icon: Wand2, title: "AI clipping", body: "Finds hooks, tension, emotion, and high-retention sections automatically." },
  { icon: Captions, title: "Animated subtitles", body: "TikTok-style captions with emoji support and keyword emphasis." },
  { icon: ChartNoAxesCombined, title: "Viral scoring", body: "Hook, emotion, retention, and subtitle density scores for every clip." },
  { icon: UploadCloud, title: "Creator automation", body: "Upload, import, process, render, and export from one workflow." },
  { icon: Layers3, title: "Multi-platform exports", body: "9:16, 16:9, and 1:1 exports for every major short-form channel." }
];

export function LandingPage() {
  return (
    <main>
      <header className="mx-auto flex max-w-7xl items-center justify-between px-4 py-5 sm:px-6 lg:px-8">
        <Logo />
        <nav className="hidden items-center gap-6 text-sm text-muted-foreground md:flex">
          <Link href="/features">Features</Link>
          <Link href="/pricing">Pricing</Link>
          <Link href="/docs">Docs</Link>
          <Link href="/blog">Blog</Link>
        </nav>
        <Button asChild size="sm">
          <Link href="/register">Start Free</Link>
        </Button>
      </header>

      <section
        className="relative min-h-[calc(100vh-82px)] overflow-hidden"
        style={{
          backgroundImage:
            "linear-gradient(90deg, rgba(7,9,15,0.94), rgba(7,9,15,0.64) 48%, rgba(7,9,15,0.28)), url('https://images.unsplash.com/photo-1492691527719-9d1e07e534b4?auto=format&fit=crop&w=1800&q=85')",
          backgroundPosition: "center",
          backgroundSize: "cover"
        }}
      >
        <div className="mx-auto flex min-h-[calc(100vh-82px)] max-w-7xl flex-col justify-center px-4 pb-24 pt-10 sm:px-6 lg:px-8">
          <Badge variant="accent" className="mb-5">Fast-Whisper + FFmpeg pipeline</Badge>
          <h1 className="max-w-4xl text-balance text-5xl font-semibold tracking-tight sm:text-6xl lg:text-7xl">
            Turn Long Videos Into Viral Shorts Automatically
          </h1>
          <p className="mt-6 max-w-2xl text-lg leading-8 text-muted-foreground">
            AI-powered clipping, subtitles, highlight detection, and vertical rendering in one workflow.
          </p>
          <div className="mt-8 flex flex-col gap-3 sm:flex-row">
            <Button asChild size="lg">
              <Link href="/register">
                Start Free <ArrowRight className="h-4 w-4" />
              </Link>
            </Button>
            <Button asChild size="lg" variant="outline">
              <Link href="/dashboard">Watch Demo</Link>
            </Button>
          </div>
          <div className="mt-10 grid max-w-2xl grid-cols-3 gap-3 text-sm">
            {["128k clips rendered", "4.8x faster publishing", "92 avg viral score"].map((metric) => (
              <div key={metric} className="rounded-md border bg-background/30 p-3 text-muted-foreground">
                <BadgeCheck className="mb-2 h-4 w-4 text-primary" />
                {metric}
              </div>
            ))}
          </div>
        </div>
      </section>

      <section className="mx-auto -mt-16 grid max-w-7xl gap-6 px-4 sm:px-6 lg:grid-cols-[0.9fr_1.1fr] lg:px-8">
        <div className="glass overflow-hidden rounded-lg">
          <div className="flex items-center justify-between border-b p-4">
            <div className="flex items-center gap-3">
              <Film className="h-5 w-5 text-primary" />
              <div>
                <p className="text-sm font-medium">Founder podcast episode 42</p>
                <p className="text-xs text-muted-foreground">Rendering 6 clips for TikTok and Shorts</p>
              </div>
            </div>
            <Badge>74%</Badge>
          </div>
          <div className="grid gap-4 p-4">
            <div className="aspect-[9/16] rounded-md border bg-[linear-gradient(160deg,#0f172a,#111827_45%,#134e4a)] p-4 shadow-2xl">
              <div className="flex h-full flex-col justify-between">
                <div className="rounded-md bg-black/35 p-3 text-sm">HOOK SCORE 91</div>
                <div className="rounded-md bg-white p-3 text-center text-lg font-black uppercase text-black">
                  This is the moment creators miss
                </div>
              </div>
            </div>
            <div className="grid grid-cols-3 gap-3">
              {["Hook 91", "Emotion 88", "Retention 96"].map((score) => (
                <div key={score} className="rounded-md bg-secondary p-3 text-center text-sm">{score}</div>
              ))}
            </div>
          </div>
        </div>
        <div className="grid gap-4 md:grid-cols-2">
          {["Podcast to Reels", "Twitch highlights", "Webinar clips", "Agency batch exports"].map((item) => (
            <div key={item} className="glass rounded-lg p-5">
              <BadgeCheck className="mb-4 h-5 w-5 text-primary" />
              <p className="font-medium">{item}</p>
              <p className="mt-2 text-sm leading-6 text-muted-foreground">
                Automated scoring, subtitles, smart crop, and ready-to-post exports.
              </p>
            </div>
          ))}
        </div>
      </section>

      <section className="mx-auto max-w-7xl px-4 py-16 sm:px-6 lg:px-8">
        <div className="mb-8 flex items-end justify-between gap-4">
          <div>
            <p className="text-sm uppercase tracking-[0.2em] text-primary">Workflow</p>
            <h2 className="mt-2 text-3xl font-semibold">From upload to ready-to-post clips</h2>
          </div>
          <Sparkles className="hidden h-8 w-8 text-accent sm:block" />
        </div>
        <div className="grid gap-4 md:grid-cols-2 lg:grid-cols-5">
          {features.map((feature) => (
            <Card key={feature.title}>
              <CardHeader>
                <feature.icon className="h-5 w-5 text-primary" />
                <CardTitle>{feature.title}</CardTitle>
              </CardHeader>
              <CardContent className="text-sm leading-6 text-muted-foreground">{feature.body}</CardContent>
            </Card>
          ))}
        </div>
      </section>
    </main>
  );
}
