import type { Metadata, Viewport } from "next";
import { Geist, Geist_Mono } from "next/font/google";
import { Providers } from "@/providers/providers";
import { MotionProvider } from "@/components/motion/motion-primitives";
import "./globals.css";

// 1. Instantiating Next.js Fonts mapped directly to your Tailwind v4 Theme custom property hooks
const sansFontConfiguration = Geist({
  variable: "--font-sans", // Ties perfectly to your --font-sans rule in globals.css
  subsets: ["latin"],
  display: "swap", // Shields layout shifting metrics across user edge locations
});

const monoFontConfiguration = Geist_Mono({
  variable: "--font-mono", // Ties perfectly to your --font-mono rule in globals.css
  subsets: ["latin"],
  display: "swap",
});

// 2. Production Viewport Configuration Matrix
export const viewport: Viewport = {
  themeColor: "#07090f", // Aligns browser canvas elements to your OKLCH engine background
  width: "device-width",
  initialScale: 1,
  maximumScale: 5,
  userScalable: true,
};

// 3. System Metadata Definition Infrastructure
export const metadata: Metadata = {
  title: {
    default: "ClipForge AI | Distributed Short-Form Video Processing Mesh",
    template: "%s | ClipForge"
  },
  description: "ClipForge turns long-form video into short-form content: AI transcription and scene analysis, ranked highlight discovery, professional Studio editing, branded rendering, and approval-controlled publishing workflows.",
  metadataBase: new URL(process.env.NEXT_PUBLIC_APP_URL || "https://clipforge.ai"),
  robots: {
    index: true,
    follow: true,
  },
  icons: {
    icon: "/favicon.ico",
    apple: "/apple-touch-icon.png",
  }
};

interface RootLayoutProps {
  children: React.ReactNode;
}

export default function RootLayout({ children }: Readonly<RootLayoutProps>) {
  return (
    <html 
      lang="en" 
      // SupressHydrationWarning blocks common browser extensions (like translation layers or password managers)
      // from throwing unhandled DOM runtime mismatch warnings during rendering execution.
      suppressHydrationWarning 
      className={`${sansFontConfiguration.variable} ${monoFontConfiguration.variable}`}
    >
      <body className="font-sans antialiased text-neutral-200 selection:bg-emerald-500/20 selection:text-emerald-400">
        <Providers>
          <MotionProvider>{children}</MotionProvider>
        </Providers>
      </body>
    </html>
  );
}
