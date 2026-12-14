"use client";

import Link from "next/link";
import { Bell, Command, Menu, UploadCloud } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Logo } from "@/components/brand/logo";
import { SignOutButton } from "@/components/app/sign-out-button";

interface AppHeaderProps {
  title: string;
  onOpenSidebar?: () => void;
}

export function AppHeader({ title, onOpenSidebar }: AppHeaderProps) {
  return (
    <header className="sticky top-0 z-40 w-full border-b border-neutral-900 bg-neutral-950/80 px-4 py-3 backdrop-blur-md sm:px-6 lg:px-8">
      <div className="flex items-center justify-between gap-4 h-9">
        
        {/* Left Segment: Brand Context or Dynamic Page Title */}
        <div className="flex items-center gap-4 min-w-0">
          <div className="flex items-center gap-2">
            {/* Mobile Sidebar Trigger Toggle */}
            <Button 
              variant="ghost" 
              size="icon" 
              className="lg:hidden shrink-0 h-8 w-8 border border-neutral-800 bg-neutral-900/20 text-neutral-400 hover:text-white" 
              onClick={onOpenSidebar}
              aria-label="Toggle Navigation Sidebar Menu"
            >
              <Menu className="h-4 w-4" />
            </Button>
            <Logo className="md:flex" />
          </div>

          {/* Visual Vertical Anchor Divider */}
          <div className="hidden h-4 w-px bg-neutral-800 lg:block shrink-0" />
          
          <h1 className="hidden text-sm font-bold tracking-tight text-neutral-200 truncate lg:block font-mono">
            {title}
          </h1>
        </div>

        {/* Right Segment: Fast Access Global Control Tools */}
        <div className="flex items-center gap-2 shrink-0">
          {/* Static Command Palette Target Trigger Button */}
          <Button 
            variant="outline" 
            size="sm" 
            className="hidden sm:inline-flex border-neutral-800 bg-neutral-950/40 hover:bg-neutral-900 text-neutral-400 hover:text-neutral-200 text-xs font-mono h-8 px-3 gap-2"
            aria-label="Trigger global system command palette lookup"
          >
            <Command className="h-3.5 w-3.5 text-neutral-500" /> 
            <span>Search Workspace...</span>
            <kbd className="pointer-events-none inline-flex h-4.5 select-none items-center gap-0.5 rounded border border-neutral-800 bg-neutral-900 px-1.5 font-mono text-[9px] font-medium text-neutral-500 opacity-100 ml-2">
              ⌘K
            </kbd>
          </Button>

          {/* Notifications Gateway Hook */}
          <Button 
            variant="outline" 
            size="icon" 
            className="border-neutral-800 bg-neutral-950/40 hover:bg-neutral-900 hover:text-white h-8 w-8 shrink-0 relative" 
            aria-label="Open notifications overlay pane"
          >
            <Bell className="h-3.5 w-3.5 text-neutral-400" />
            {/* Active Indicator Pulse Node */}
            <span className="absolute top-1.5 right-1.5 d-flex h-1.5 w-1.5 rounded-full bg-emerald-500 shadow-sm shadow-emerald-500/50" />
          </Button>

          <SignOutButton className="hidden sm:inline-flex" />

          {/* Core Master Action: Ingestion Upload Trigger Pipeline */}
          <Button 
            asChild 
            size="sm"
            className="bg-emerald-500 hover:bg-emerald-600 text-neutral-950 font-bold text-xs h-8 px-3 transition-colors shadow-sm shadow-emerald-500/10"
          >
            <Link href="/dashboard/upload" className="flex items-center gap-1.5">
              <UploadCloud className="h-3.5 w-3.5 stroke-[2.5]" /> 
              <span className="hidden xs:inline">Ingest Video</span>
            </Link>
          </Button>
        </div>

      </div>
    </header>
  );
}
