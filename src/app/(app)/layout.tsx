"use client";

import { useState } from "react";
import { usePathname } from "next/navigation";
import { AppHeader } from "@/components/app/app-header";
import { AppSidebar } from "@/components/app/app-sidebar";
import { Sheet, SheetContent } from "@/components/ui/sheet";

export default function AppLayout({ children }: { children: React.ReactNode }) {
  const pathname = usePathname();
  const [isMobileSidebarOpen, setIsMobileSidebarOpen] = useState(false);

  // Dynamic Route Title Parsing Dictionary for the Mercā Engine
  const getRouteTitle = (path: string | null): string => {
    if (!path) return "Workspace Console";
    if (path.startsWith("/dashboard/upload")) return "Video Ingestion Pipeline";
    if (path.startsWith("/dashboard/projects")) return "Project Clusters";
    if (path.startsWith("/dashboard/clips")) return "AI Generated Clips";
    if (path.startsWith("/dashboard/editor")) return "Linear Clip Canvas";
    if (path.startsWith("/dashboard/analytics")) return "Engine Analytics";
    if (path.startsWith("/dashboard/billing")) return "Usage Metering & Billing";
    if (path.startsWith("/dashboard/settings")) return "Engine Configuration";
    return "Workspace Console";
  };

  const dynamicTitle = getRouteTitle(pathname);

  return (
    <div className="flex min-h-screen w-full bg-neutral-950 text-neutral-200 antialiased selection:bg-emerald-500/20 selection:text-emerald-400">
      
      {/* Desktop Sidebar Anchor Component */}
      <AppSidebar />

      {/* Mobile Drawer Slide-out Sheet Enclosure */}
      <Sheet open={isMobileSidebarOpen} onOpenChange={setIsMobileSidebarOpen}>
        <SheetContent 
          side="left" 
          className="p-0 w-64 bg-neutral-950 border-r border-neutral-900 text-neutral-200"
        >
          {/* Reuse the exact sidebar layout inside the mobile overlay frame */}
          <div className="h-full w-full lg:hidden">
            <AppSidebar />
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
          <div className="animate-in fade-in duration-300">
            {children}
          </div>
        </main>
      </div>

    </div>
  );
}
