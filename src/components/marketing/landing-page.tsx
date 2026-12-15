"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import {
  ArrowRight, BookOpen, CheckCircle2, Clapperboard, Film, Gauge, Layers,
  Menu, Mic, Podcast, GraduationCap, Building2, Megaphone, Rocket, Scissors,
  Search, Send, ShieldCheck, Sparkles, UploadCloud, Wand2, X,
} from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Logo } from "@/components/brand/logo";
import { SignOutButton } from "@/components/app/sign-out-button";
import { cn } from "@/lib/utils";
import { Reveal, Stagger, StaggerItem } from "@/components/motion/motion-primitives";

const NAV_LINKS = [
  { label: "Product", href: "#capabilities" },
  { label: "Workflow", href: "#workflow" },
  { label: "Use Cases", href: "#use-cases" },
  { label: "Pricing", href: "/pricing" },
  { label: "Documentation", href: "/docs" },
];

const CAPABILITIES = [
  {
    icon: UploadCloud,
    title: "Video ingestion",
    body: "Upload a video file or ingest a supported public social-media URL — no OAuth connection required for publicly accessible media. Private, restricted, or inaccessible sources may not be supported.",
  },
  {
    icon: Mic,
    title: "Transcription & media analysis",
    body: "WhisperX transcription with speaker diarization and PySceneDetect scene analysis produce timestamped speech and scene understanding for every source.",
  },
  {
    icon: Search,
    title: "AI clip discovery",
    body: "Highlight detection ranks candidate moments with explainable scoring signals — hook strength, context, narrative completeness, and endings — plus prompt-based discovery when you describe the moment you need.",
  },
  {
    icon: Scissors,
    title: "Professional Studio editing",
    body: "Trim, reframe, and polish clips in the Studio editor: editable captions, audio cleanup, subject-aware reframing, and 9:16, 1:1, and 16:9 formats.",
  },
  {
    icon: Film,
    title: "Rendering & export",
    body: "FFmpeg and Remotion render finished clips (with Auto-Editor in the processing pipeline where applicable). Exports are stored privately and delivered through short-lived signed URLs.",
  },
  {
    icon: Layers,
    title: "Brand Kit & reusable styles",
    body: "Save logos, colors, caption styles, and editing presets as a reusable Brand Kit — and install community presets from the marketplace — so every clip looks on-brand.",
  },
  {
    icon: Wand2,
    title: "Automation with human approval",
    body: "Configure agent workflows that process uploads, generate a set number of clips, and prepare exports. Approval policies keep a human in control before rendering or publishing — nothing publishes without your authorization.",
  },
  {
    icon: Send,
    title: "Publishing & analytics",
    body: "Prepare and schedule exports for connected platforms, then review stored performance records where platforms provide them. ClipForge never invents analytics — unavailable metrics are shown as unavailable.",
  },
];

const WORKFLOW = [
  { icon: UploadCloud, title: "Import a video", body: "Upload a file or paste a supported public URL." },
  { icon: Mic, title: "Analyze speech & scenes", body: "WhisperX diarization and scene detection map the content." },
  { icon: Sparkles, title: "Discover highlights", body: "Moments are ranked with explainable hook and narrative signals." },
  { icon: Scissors, title: "Edit & customize", body: "Captions, reframing, branding, and pacing in Studio." },
  { icon: Film, title: "Render & export", body: "Platform-ready renders via FFmpeg and Remotion." },
  { icon: Send, title: "Prepare & review", body: "Approve, publish through connected providers, and track stored performance." },
];

const USE_CASES = [
  { icon: Podcast, title: "Podcast creators", body: "Turn hour-long episodes into a week of clips without scrubbing timelines by hand." },
  { icon: Film, title: "YouTubers", body: "Repurpose long-form videos into Shorts, Reels, and TikToks from the same source." },
  { icon: Megaphone, title: "Content marketing teams", body: "Standardize brand, captions, and export formats across every asset your team ships." },
  { icon: Building2, title: "Agencies", body: "Run client workspaces with shared projects, reviewer approvals, and per-client Brand Kits." },
  { icon: GraduationCap, title: "Educators", body: "Extract lectures and tutorials into focused, searchable short lessons." },
  { icon: Rocket, title: "Businesses & social managers", body: "Plan repeatable workflows — ingest, clip, approve, schedule — instead of one-off edits." },
];

const STACK = ["WhisperX", "PySceneDetect", "Auto-Editor", "Remotion", "FFmpeg"];

function StudioPreview() {
  return (
    <div aria-hidden="true" className="pointer-events-none select-none">
      <div className="overflow-hidden rounded-2xl border border-neutral-800 bg-neutral-900/60 shadow-2xl shadow-black/50 ring-1 ring-white/5">
        <div className="flex items-center gap-2 border-b border-neutral-800 bg-neutral-950/70 px-4 py-3">
          <span className="h-2.5 w-2.5 rounded-full bg-neutral-700" />
          <span className="h-2.5 w-2.5 rounded-full bg-neutral-700" />
          <span className="h-2.5 w-2.5 rounded-full bg-emerald-500/70" />
          <span className="ml-2 truncate font-mono text-[11px] text-neutral-400">ClipForge Studio — founder-podcast-ep42.mp4</span>
          <span className="ml-auto hidden rounded-full border border-emerald-500/30 bg-emerald-500/10 px-2 py-0.5 font-mono text-[10px] font-semibold text-emerald-300 sm:block">9:16 export</span>
        </div>
        <div className="grid gap-0 sm:grid-cols-[1fr_auto]">
          <div className="space-y-2.5 border-b border-neutral-800 p-4 sm:border-b-0 sm:border-r">
            {[
              ["00:12:04", "“Most teams miss this entirely when they launch…”", true],
              ["00:12:31", "“…the first ten seconds decide whether anyone stays.”", false],
              ["00:13:02", "“Here is the exact framework we use instead.”", false],
            ].map(([time, text, active]) => (
              <div key={String(time)} className={cn("flex items-start gap-2 rounded-lg px-2.5 py-2", active ? "bg-emerald-500/10 ring-1 ring-emerald-500/30" : "bg-neutral-950/50")}>
                <span className="mt-0.5 shrink-0 font-mono text-[10px] text-neutral-500">{time}</span>
                <span className="text-xs leading-snug text-neutral-300">{text}</span>
              </div>
            ))}
            <div className="flex flex-wrap gap-1.5 pt-1">
              {["Hook strength", "Clear context", "Complete thought"].map((chip) => (
                <span key={chip} className="rounded-full border border-neutral-800 bg-neutral-950/60 px-2 py-0.5 text-[10px] text-neutral-400">{chip}</span>
              ))}
            </div>
          </div>
          <div className="flex items-center justify-center p-4">
            <div className="flex aspect-[9/16] w-32 flex-col justify-between rounded-xl border border-neutral-700 bg-gradient-to-b from-neutral-800 to-neutral-950 p-3 shadow-inner sm:w-36">
              <span className="w-fit rounded-md bg-neutral-950/80 px-2 py-1 font-mono text-[9px] uppercase tracking-wider text-neutral-400">Hook <span className="font-bold text-emerald-300">91</span></span>
              <div className="space-y-2">
                <p className="rounded-lg bg-white px-2.5 py-2 text-center text-[11px] font-black uppercase leading-tight tracking-tight text-neutral-950">The first ten seconds decide everything</p>
                <div className="mx-auto h-1 w-16 rounded-full bg-emerald-400" />
              </div>
              <span className="text-center font-mono text-[9px] text-neutral-500">karaoke captions · brand kit applied</span>
            </div>
          </div>
        </div>
        <div className="grid grid-cols-3 divide-x divide-neutral-800 border-t border-neutral-800 bg-neutral-950/60 text-center">
          {[["Hook", "91"], ["Context", "88"], ["Ending", "96"]].map(([label, value]) => (
            <div key={label} className="px-2 py-2.5">
              <span className="block text-[9px] font-semibold uppercase tracking-wider text-neutral-500">{label} score</span>
              <span className="mt-0.5 block text-sm font-bold text-neutral-100">{value}</span>
            </div>
          ))}
        </div>
      </div>
      <p className="mt-3 text-center text-[11px] text-neutral-500">Illustrative preview of the Studio workflow — scores and clips vary by content.</p>
    </div>
  );
}

export function LandingPage({ isAuthenticated = false }: { isAuthenticated?: boolean }) {
  const [menuOpen, setMenuOpen] = useState(false);
  const [scrolled, setScrolled] = useState(false);

  useEffect(() => {
    const onScroll = () => setScrolled(window.scrollY > 8);
    onScroll();
    window.addEventListener("scroll", onScroll, { passive: true });
    return () => window.removeEventListener("scroll", onScroll);
  }, []);

  const primaryHref = isAuthenticated ? "/dashboard" : "/register";
  const primaryLabel = isAuthenticated ? "Open your workspace" : "Start Creating";

  return (
    <div className="min-h-screen bg-neutral-950 text-neutral-200 antialiased selection:bg-emerald-500/30 selection:text-emerald-200">
      <header className={cn(
        "sticky top-0 z-50 border-b backdrop-blur-md transition-colors",
        scrolled ? "border-neutral-800 bg-neutral-950/90 shadow-lg shadow-black/20" : "border-neutral-900 bg-neutral-950/70",
      )}>
        <div className="mx-auto flex max-w-7xl items-center justify-between gap-4 px-4 py-3.5 sm:px-6 lg:px-8">
          <Link href="/" aria-label="ClipForge home" className="shrink-0"><Logo /></Link>
          <nav aria-label="Primary" className="hidden items-center gap-7 text-sm font-medium text-neutral-400 lg:flex">
            {NAV_LINKS.map((link) => (
              <Link key={link.label} href={link.href} className="transition-colors hover:text-neutral-50">{link.label}</Link>
            ))}
          </nav>
          <div className="flex items-center gap-2">
            {isAuthenticated ? (
              <>
                <SignOutButton className="hidden sm:inline-flex" />
                <Button asChild size="sm" className="bg-emerald-500 font-semibold text-neutral-950 hover:bg-emerald-400">
                  <Link href="/dashboard">Dashboard</Link>
                </Button>
              </>
            ) : (
              <>
                <Button asChild variant="ghost" size="sm" className="hidden text-neutral-300 hover:text-neutral-50 sm:inline-flex">
                  <Link href="/login">Sign In</Link>
                </Button>
                <Button asChild size="sm" className="bg-emerald-500 font-semibold text-neutral-950 hover:bg-emerald-400">
                  <Link href="/register">Get Started</Link>
                </Button>
              </>
            )}
            <Button
              type="button" variant="ghost" size="icon" className="lg:hidden"
              aria-expanded={menuOpen} aria-controls="mobile-nav" aria-label={menuOpen ? "Close navigation menu" : "Open navigation menu"}
              onClick={() => setMenuOpen((v) => !v)}
            >
              {menuOpen ? <X className="h-5 w-5" aria-hidden="true" /> : <Menu className="h-5 w-5" aria-hidden="true" />}
            </Button>
          </div>
        </div>
        {menuOpen && (
          <nav id="mobile-nav" aria-label="Mobile" className="border-t border-neutral-900 bg-neutral-950/95 px-4 py-3 lg:hidden">
            <ul className="space-y-1">
              {NAV_LINKS.map((link) => (
                <li key={link.label}>
                  <Link href={link.href} onClick={() => setMenuOpen(false)} className="block rounded-md px-3 py-2.5 text-sm font-medium text-neutral-300 hover:bg-neutral-900 hover:text-neutral-50">{link.label}</Link>
                </li>
              ))}
              {isAuthenticated ? (
                <li className="flex items-center gap-2 px-3 py-2.5">
                  <Link href="/dashboard" onClick={() => setMenuOpen(false)} className="text-sm font-medium text-emerald-300">Dashboard</Link>
                  <SignOutButton />
                </li>
              ) : (
                <>
                  <li><Link href="/login" onClick={() => setMenuOpen(false)} className="block rounded-md px-3 py-2.5 text-sm font-medium text-neutral-300 hover:bg-neutral-900 hover:text-neutral-50">Sign In</Link></li>
                  <li><Link href="/register" onClick={() => setMenuOpen(false)} className="block rounded-md px-3 py-2.5 text-sm font-medium text-neutral-300 hover:bg-neutral-900 hover:text-neutral-50">Get Started</Link></li>
                </>
              )}
            </ul>
          </nav>
        )}
      </header>

      <main>
        <section className="relative overflow-hidden">
          <div aria-hidden="true" className="absolute inset-0 bg-[radial-gradient(ellipse_55%_45%_at_50%_0%,rgba(16,185,129,0.12),transparent_70%)]" />
          <div aria-hidden="true" className="absolute inset-0 bg-[linear-gradient(to_right,#171717_1px,transparent_1px),linear-gradient(to_bottom,#171717_1px,transparent_1px)] bg-[size:4rem_4rem] opacity-15 [mask-image:radial-gradient(ellipse_65%_55%_at_50%_0%,#000_60%,transparent_100%)]" />
          <div className="relative mx-auto grid max-w-7xl items-center gap-12 px-4 pb-20 pt-16 sm:px-6 lg:grid-cols-2 lg:px-8 lg:pb-28 lg:pt-24">
            <Reveal className="max-w-2xl">
              <div className="space-y-6">
              <Badge variant="accent" className="w-fit font-mono text-[10px] uppercase tracking-[0.18em]">AI video production platform</Badge>
              <h1 className="text-balance text-4xl font-black leading-[1.08] tracking-tight text-neutral-50 sm:text-5xl lg:text-6xl">
                Turn long-form video into high-performing short-form content.
              </h1>
              <p className="max-w-xl text-base leading-relaxed text-neutral-400 sm:text-lg">
                ClipForge ingests your video, analyzes speech and scenes, discovers the moments worth posting, and helps you edit, caption, render, and prepare them for distribution — with human approval where it matters.
              </p>
              <div className="flex flex-col gap-3 pt-2 sm:flex-row">
                <Button asChild size="lg" className="bg-emerald-500 font-semibold text-neutral-950 shadow-lg shadow-emerald-500/20 hover:bg-emerald-400">
                  <Link href={primaryHref} className="group">
                    {primaryLabel}
                    <ArrowRight className="h-4 w-4 transition-transform group-hover:translate-x-0.5" aria-hidden="true" />
                  </Link>
                </Button>
                <Button asChild size="lg" variant="outline" className="border-neutral-800 bg-neutral-900/50 font-semibold text-neutral-100 hover:bg-neutral-900">
                  <Link href="#capabilities">Explore Features</Link>
                </Button>
              </div>
              <ul className="flex flex-wrap items-center gap-x-4 gap-y-1.5 pt-2 text-xs text-neutral-500">
                {["WhisperX transcription", "Explainable clip ranking", "Brand Kit & presets", "Approval-controlled publishing"].map((item) => (
                  <li key={item} className="flex items-center gap-1.5">
                    <CheckCircle2 className="h-3.5 w-3.5 text-emerald-400" aria-hidden="true" />{item}
                  </li>
                ))}
              </ul>
            </div>
            </Reveal>
            <StudioPreview />
          </div>
        </section>

        <section id="capabilities" className="scroll-mt-24 border-t border-neutral-900">
          <div className="mx-auto max-w-7xl px-4 py-20 sm:px-6 lg:px-8">
            <Reveal>
              <div className="max-w-2xl space-y-3">
              <p className="font-mono text-[11px] font-bold uppercase tracking-[0.22em] text-emerald-400">Product capabilities</p>
              <h2 className="text-3xl font-bold tracking-tight text-neutral-50 sm:text-4xl">Everything from ingest to export, in one workspace</h2>
              <p className="text-sm leading-relaxed text-neutral-400 sm:text-base">Each capability below reflects functionality in the current application. Where a source or platform limits access, ClipForge says so instead of guessing.</p>
            </div>
            </Reveal>
            <Stagger className="mt-10 grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
              {CAPABILITIES.map((cap) => (
                <StaggerItem key={cap.title}>
                <article className="h-full rounded-xl border border-neutral-800 bg-neutral-900/40 p-5 transition-colors hover:border-neutral-700 hover:bg-neutral-900/70">
                  <div className="mb-3 flex h-9 w-9 items-center justify-center rounded-lg border border-neutral-800 bg-neutral-950/70">
                    <cap.icon className="h-4.5 w-4.5 text-emerald-400" aria-hidden="true" />
                  </div>
                  <h3 className="text-sm font-semibold text-neutral-50">{cap.title}</h3>
                  <p className="mt-2 text-[13px] leading-relaxed text-neutral-400">{cap.body}</p>
                </article>
                </StaggerItem>
              ))}
            </Stagger>
          </div>
        </section>

        <section id="workflow" className="scroll-mt-24 border-t border-neutral-900 bg-neutral-900/20">
          <div className="mx-auto max-w-7xl px-4 py-20 sm:px-6 lg:px-8">
            <Reveal>
              <div className="max-w-2xl space-y-3">
              <p className="font-mono text-[11px] font-bold uppercase tracking-[0.22em] text-emerald-400">How it works</p>
              <h2 className="text-3xl font-bold tracking-tight text-neutral-50 sm:text-4xl">From long-form source to ready-to-post clips</h2>
            </div>
            </Reveal>
            <Reveal>
            <ol className="relative mt-12 grid gap-8 sm:grid-cols-2 lg:grid-cols-6 lg:gap-4">
              {WORKFLOW.map((step, index) => (
                <li key={step.title} className="relative">
                  {index < WORKFLOW.length - 1 && <span aria-hidden="true" className="absolute left-10 top-5 hidden h-px w-[calc(100%-2.5rem)] bg-neutral-800 lg:block" />}
                  <div className="flex items-center gap-3">
                    <span className="z-10 flex h-10 w-10 shrink-0 items-center justify-center rounded-full border border-emerald-500/40 bg-neutral-950 font-mono text-xs font-bold text-emerald-300">{index + 1}</span>
                    <step.icon className="h-4 w-4 text-neutral-500" aria-hidden="true" />
                  </div>
                  <h3 className="mt-4 text-sm font-semibold text-neutral-50">{step.title}</h3>
                  <p className="mt-1.5 text-[13px] leading-relaxed text-neutral-400">{step.body}</p>
                </li>
              ))}
            </ol>
            </Reveal>
          </div>
        </section>

        <section id="use-cases" className="scroll-mt-24 border-t border-neutral-900">
          <div className="mx-auto max-w-7xl px-4 py-20 sm:px-6 lg:px-8">
            <Reveal>
              <div className="max-w-2xl space-y-3">
              <p className="font-mono text-[11px] font-bold uppercase tracking-[0.22em] text-emerald-400">Use cases</p>
              <h2 className="text-3xl font-bold tracking-tight text-neutral-50 sm:text-4xl">Built for people who publish video every week</h2>
            </div>
            </Reveal>
            <Stagger className="mt-10 grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
              {USE_CASES.map((item) => (
                <StaggerItem key={item.title}>
                <article className="h-full rounded-xl border border-neutral-800 bg-neutral-900/40 p-5 transition-colors hover:border-neutral-700 hover:bg-neutral-900/70">
                  <item.icon className="h-5 w-5 text-emerald-400" aria-hidden="true" />
                  <h3 className="mt-3 text-sm font-semibold text-neutral-50">{item.title}</h3>
                  <p className="mt-2 text-[13px] leading-relaxed text-neutral-400">{item.body}</p>
                </article>
                </StaggerItem>
              ))}
            </Stagger>
          </div>
        </section>

        <section className="border-t border-neutral-900 bg-neutral-900/20">
          <div className="mx-auto max-w-7xl px-4 py-20 sm:px-6 lg:px-8">
            <Reveal>
            <div className="grid gap-10 lg:grid-cols-2 lg:items-start">
              <div className="space-y-3">
                <p className="font-mono text-[11px] font-bold uppercase tracking-[0.22em] text-emerald-400">Technology &amp; reliability</p>
                <h2 className="text-3xl font-bold tracking-tight text-neutral-50 sm:text-4xl">A serious pipeline, not a black box</h2>
                <p className="max-w-xl text-sm leading-relaxed text-neutral-400 sm:text-base">
                  ClipForge composes established media tools into one observable workflow — so you can trace a clip from source timestamp to exported file.
                </p>
                <ul className="flex flex-wrap gap-2 pt-2">
                  {STACK.map((name) => (
                    <li key={name} className="flex items-center gap-1.5 rounded-full border border-neutral-800 bg-neutral-950/70 px-3 py-1.5 text-xs font-medium text-neutral-300">
                      <Gauge className="h-3 w-3 text-emerald-400" aria-hidden="true" />{name}
                    </li>
                  ))}
                </ul>
              </div>
              <ul className="space-y-3">
                {[
                  ["Secure-by-default data boundaries", "Supabase Auth with row-level security isolates every user, project, and workspace."],
                  ["Private artifacts", "Rendered exports stay in private storage and are shared through short-lived signed URLs."],
                  ["Human-controlled automation", "Approval policies gate rendering and publishing; consequential actions are audited."],
                  ["Measured, not invented", "Analytics reflect stored platform records where available — unavailable data is labeled unavailable."],
                ].map(([title, body]) => (
                  <li key={title} className="flex gap-3 rounded-xl border border-neutral-800 bg-neutral-950/60 p-4">
                    <ShieldCheck className="mt-0.5 h-4 w-4 shrink-0 text-emerald-400" aria-hidden="true" />
                    <span>
                      <span className="block text-sm font-semibold text-neutral-50">{title}</span>
                      <span className="mt-1 block text-[13px] leading-relaxed text-neutral-400">{body}</span>
                    </span>
                  </li>
                ))}
              </ul>
            </div>
            </Reveal>
          </div>
        </section>

        <section className="border-t border-neutral-900">
          <div className="mx-auto max-w-7xl px-4 py-20 sm:px-6 lg:px-8">
            <Reveal>
            <div className="rounded-2xl border border-emerald-500/25 bg-gradient-to-br from-emerald-500/10 via-neutral-900/60 to-neutral-950 px-6 py-12 text-center sm:px-12">
              <Clapperboard className="mx-auto h-8 w-8 text-emerald-300" aria-hidden="true" />
              <h2 className="mx-auto mt-4 max-w-2xl text-balance text-3xl font-bold tracking-tight text-neutral-50 sm:text-4xl">Your next long-form video is already a week of clips.</h2>
              <p className="mx-auto mt-3 max-w-xl text-sm leading-relaxed text-neutral-400 sm:text-base">Import it, review the ranked highlights, and export on-brand shorts — without a timeline-scrubbing marathon.</p>
              <div className="mt-7 flex flex-col justify-center gap-3 sm:flex-row">
                <Button asChild size="lg" className="bg-emerald-500 font-semibold text-neutral-950 shadow-lg shadow-emerald-500/20 hover:bg-emerald-400">
                  <Link href={primaryHref}>{primaryLabel}<ArrowRight className="ml-1 h-4 w-4" aria-hidden="true" /></Link>
                </Button>
                <Button asChild size="lg" variant="outline" className="border-neutral-800 bg-neutral-950/60 font-semibold text-neutral-100 hover:bg-neutral-900">
                  <Link href="/pricing">See pricing</Link>
                </Button>
              </div>
            </div>
            </Reveal>
          </div>
        </section>
      </main>

      <footer className="border-t border-neutral-900">
        <div className="mx-auto grid max-w-7xl gap-10 px-4 py-14 sm:px-6 md:grid-cols-[1.4fr_1fr_1fr_1fr] lg:px-8">
          <div className="space-y-3">
            <Logo />
            <p className="max-w-xs text-[13px] leading-relaxed text-neutral-500">AI video production for creators, teams, and agencies — ingest, discover, edit, render, and prepare short-form content.</p>
            <p className="flex items-center gap-1.5 text-[11px] text-neutral-600"><BookOpen className="h-3.5 w-3.5" aria-hidden="true" /> Built with WhisperX · PySceneDetect · Remotion · FFmpeg</p>
          </div>
          <nav aria-label="Product">
            <h3 className="text-xs font-bold uppercase tracking-wider text-neutral-300">Product</h3>
            <ul className="mt-3 space-y-2 text-[13px] text-neutral-500">
              <li><Link href="/features" className="hover:text-neutral-200">Features</Link></li>
              <li><Link href="/pricing" className="hover:text-neutral-200">Pricing</Link></li>
              <li><Link href="#workflow" className="hover:text-neutral-200">Workflow</Link></li>
              <li><Link href="#use-cases" className="hover:text-neutral-200">Use cases</Link></li>
            </ul>
          </nav>
          <nav aria-label="Resources">
            <h3 className="text-xs font-bold uppercase tracking-wider text-neutral-300">Resources</h3>
            <ul className="mt-3 space-y-2 text-[13px] text-neutral-500">
              <li><Link href="/docs" className="hover:text-neutral-200">Documentation</Link></li>
              <li><Link href="/blog" className="hover:text-neutral-200">System changelog</Link></li>
              <li><Link href="/features" className="hover:text-neutral-200">Platform overview</Link></li>
            </ul>
          </nav>
          <nav aria-label="Account">
            <h3 className="text-xs font-bold uppercase tracking-wider text-neutral-300">Account</h3>
            <ul className="mt-3 space-y-2 text-[13px] text-neutral-500">
              {isAuthenticated ? (
                <li><Link href="/dashboard" className="hover:text-neutral-200">Open dashboard</Link></li>
              ) : (
                <>
                  <li><Link href="/login" className="hover:text-neutral-200">Sign in</Link></li>
                  <li><Link href="/register" className="hover:text-neutral-200">Get started</Link></li>
                  <li><Link href="/forgot-password" className="hover:text-neutral-200">Reset password</Link></li>
                </>
              )}
            </ul>
          </nav>
        </div>
        <div className="border-t border-neutral-900">
          <div className="mx-auto flex max-w-7xl flex-wrap items-center justify-between gap-2 px-4 py-4 text-[11px] text-neutral-600 sm:px-6 lg:px-8">
            <p>© {new Date().getFullYear()} ClipForge. All rights reserved.</p>
            <p className="flex items-center gap-1.5"><Sparkles className="h-3.5 w-3.5 text-emerald-500" aria-hidden="true" /> Long-form in. Short-form out.</p>
          </div>
        </div>
      </footer>
    </div>
  );
}
