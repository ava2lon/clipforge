"use client";

import { useState } from "react";
import { usePathname } from "next/navigation";
import { AppHeader } from "@/components/app/app-header";
import { AppSidebar } from "@/components/app/app-sidebar";
import { Sheet, SheetContent } from "@/components/ui/sheet";
import { motion } from "framer-motion";
import { EASE_EMPHASIS, MOTION_DURATIONS } from "@/lib/motion";

export default function AppLayout({ children }: { children: React.ReactNode }) {
  const pathname = usePathname();
  const [isMobileSidebarOpen, setIsMobileSidebarOpen] = useState(false);

  // Route title for the app header
  const getRouteTitle = (path: string | null): string => {
    if (!path) return "Overview";
    if (path.startsWith("/dashboard/upload")) return "Upload video";
    if (path.startsWith("/dashboard/projects")) return "Projects";
    if (path.startsWith("/projects/")) return "Project";
    if (path.startsWith("/dashboard/clips")) return "Clips";
    if (path.startsWith("/dashboard/studio") || path.startsWith("/dashboard/editor")) return "Studio Editor";
    if (path.startsWith("/dashboard/brand-kit")) return "Brand Kit";
    if (path.startsWith("/dashboard/marketplace")) return "Marketplace";
    if (path.startsWith("/dashboard/agent")) return "Content Agent";
    if (path.startsWith("/dashboard/publishing")) return "Publishing";
    if (path.startsWith("/dashboard/analytics") || path.startsWith("/analytics")) return "Analytics";
    if (path.startsWith("/dashboard/reviews")) return "Reviews";
    if (path.startsWith("/dashboard/workspace")) return "Workspace & team";
    if (path.startsWith("/dashboard/developers")) return "Developers";
    if (path.startsWith("/billing")) return "Billing";
    if (path.startsWith("/dashboard/settings")) return "Settings";
    return "Overview";
  };

  const dynamicTitle = getRouteTitle(pathname);

  return (
    <div className="flex min-h-screen w-full bg-background text-foreground antialiased">
      
      {/* Desktop Sidebar Anchor Component */}
      <AppSidebar />

      {/* Mobile Drawer Slide-out Sheet Enclosure */}
      <Sheet open={isMobileSidebarOpen} onOpenChange={setIsMobileSidebarOpen}>
        <SheetContent 
          side="left" 
          className="p-0 w-64 bg-background border-r border-border text-foreground"
        >
          {/* Reuse the exact sidebar layout inside the mobile overlay frame */}
          <div className="h-full w-full lg:hidden">
            <AppSidebar mobile />
          </div>
        </SheetContent>
      </Sheet>

      {/* Main Structural Layout Content Column Frame */}
      <div className="flex flex-col min-w-0 flex-1">
        <AppHeader 
          title={dynamicTitle} 
          onOpenSidebar={() => setIsMobileSidebarOpen(true)} 
        />
        
        {/* Scrollable Main Ingestion Viewport Boundary */}
        <main className="flex-1 overflow-y-auto p-4 sm:p-6 lg:p-8 max-w-[1600px] w-full mx-auto">
          <motion.div
            key={pathname ?? "root"}
            initial={{ opacity: 0, y: 8 }}
            animate={{ opacity: 1, y: 0 }}
            transition={{ duration: MOTION_DURATIONS.normal, ease: EASE_EMPHASIS }}
          >
            {children}
          </motion.div>
        </main>
      </div>

    </div>
  );
}
