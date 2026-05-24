import { LandingPage } from "@/components/marketing/landing-page";

// Production Metadata Engine Definition
export const metadata = {
  title: "ClipForge AI | Distributed Short-Form Video Processing Mesh",
  description: "Automate short-form video generation at scale. ClipForge orchestrates automated transcription pipelines, semantic highlight ranking metrics, and stateless parallel FFmpeg 9:16 rendering clusters.",
  openGraph: {
    title: "ClipForge AI | Distributed Short-Form Video Processing Mesh",
    description: "Automate short-form video generation at scale. Orchestrate automated transcription pipelines and stateless parallel FFmpeg 9:16 rendering clusters.",
    url: "https://clipforge.ai",
    siteName: "ClipForge AI",
    locale: "en_US",
    type: "website",
  },
  twitter: {
    card: "summary_large_image",
    title: "ClipForge AI | Distributed Short-Form Video Processing Mesh",
    description: "Automate short-form video generation at scale with decoupled cloud compute networks.",
    creator: "@clipforge",
  },
};

export default function HomePage() {
  return (
    // Explicit system shell matching your Tailwind CSS v4 design boundaries
    <div className="min-h-screen bg-neutral-950 text-neutral-200 antialiased selection:bg-emerald-500/20 selection:text-emerald-400 overflow-x-hidden">
      <LandingPage />
    </div>
  );
}
