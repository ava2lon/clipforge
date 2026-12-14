import { LandingPage } from "@/components/marketing/landing-page";
import { createClient } from "@/lib/supabase/server";

export const metadata = {
  title: "ClipForge — Turn Long-Form Video Into Short-Form Content",
  description:
    "ClipForge is an AI video production platform: ingest video, transcribe and analyze it, discover ranked highlights, edit and caption clips in Studio, then render and prepare them for distribution with human approval.",
  openGraph: {
    title: "ClipForge — Turn Long-Form Video Into Short-Form Content",
    description:
      "AI clip discovery, professional Studio editing, branded renders, and approval-controlled publishing workflows for creators, teams, and agencies.",
    url: "https://clipforge.ai",
    siteName: "ClipForge",
    locale: "en_US",
    type: "website",
  },
  twitter: {
    card: "summary_large_image",
    title: "ClipForge — Turn Long-Form Video Into Short-Form Content",
    description:
      "Ingest, analyze, discover highlights, edit, render, and prepare short-form video — with human approval where it matters.",
    creator: "@clipforge",
  },
};

export default async function HomePage() {
  let isAuthenticated = false;
  try {
    const supabase = await createClient();
    const { data: { user } } = await supabase.auth.getUser();
    isAuthenticated = Boolean(user);
  } catch {
    isAuthenticated = false;
  }
  return (
    <div className="min-h-screen overflow-x-hidden bg-neutral-950 text-neutral-200 antialiased selection:bg-emerald-500/20 selection:text-emerald-400">
      <LandingPage isAuthenticated={isAuthenticated} />
    </div>
  );
}
