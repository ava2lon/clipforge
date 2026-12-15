"use client";

import Link from "next/link";
import { ClipboardCheck, Menu, UploadCloud } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Logo } from "@/components/brand/logo";
import { SignOutButton } from "@/components/app/sign-out-button";

interface AppHeaderProps {
  title: string;
  onOpenSidebar?: () => void;
}

export function AppHeader({ title, onOpenSidebar }: AppHeaderProps) {
  return (
    <header className="sticky top-0 z-40 w-full border-b border-border bg-background/80 px-4 py-3 backdrop-blur-md sm:px-6 lg:px-8">
      <div className="flex items-center justify-between gap-4 h-9">
        
        {/* Left Segment: Brand Context or Dynamic Page Title */}
        <div className="flex items-center gap-4 min-w-0">
          <div className="flex items-center gap-2">
            {/* Mobile Sidebar Trigger Toggle */}
            <Button 
              variant="ghost" 
              size="icon" 
              className="lg:hidden shrink-0 h-8 w-8 border border-border bg-card/50 text-muted-foreground hover:text-foreground" 
              onClick={onOpenSidebar}
              aria-label="Toggle Navigation Sidebar Menu"
            >
              <Menu className="h-4 w-4" />
            </Button>
            <Logo className="md:flex" />
          </div>

          {/* Visual Vertical Anchor Divider */}
          <div className="hidden h-4 w-px bg-border lg:block shrink-0" />
          
          <h1 className="hidden text-sm font-semibold tracking-tight text-foreground truncate lg:block">
            {title}
          </h1>
        </div>

        {/* Right Segment: Fast Access Global Control Tools */}
        <div className="flex items-center gap-2 shrink-0">
          <Button
            asChild
            variant="outline"
            size="sm"
            className="hidden h-8 border-border bg-card/50 text-xs text-muted-foreground hover:text-foreground sm:inline-flex"
          >
            <Link href="/dashboard/projects" aria-label="Find a project">Find a project…</Link>
          </Button>

          <Button
            asChild
            variant="outline"
            size="icon"
            className="h-8 w-8 shrink-0 border-border bg-card/50 text-muted-foreground hover:text-foreground"
          >
            <Link href="/dashboard/reviews" aria-label="Review queue">
              <ClipboardCheck className="h-4 w-4" />
            </Link>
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
              <span className="hidden xs:inline">Upload video</span>
            </Link>
          </Button>
        </div>

      </div>
    </header>
  );
}
