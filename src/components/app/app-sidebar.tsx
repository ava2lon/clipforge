"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import {
  BarChart3,
  CreditCard,
  FolderKanban,
  LayoutDashboard,
  Scissors,
  Settings,
  Upload,
  Cpu
} from "lucide-react";
import { Logo } from "@/components/brand/logo";
import { cn } from "@/lib/utils";

type NavItem = {
  title: string;
  href: string;
  icon: React.ComponentType<{ className?: string }>;
};

const items: NavItem[] = [
  { title: "Dashboard Overview", href: "/dashboard", icon: LayoutDashboard },
  { title: "Video Ingestion", href: "/dashboard/upload", icon: Upload },
  { title: "Project Clusters", href: "/dashboard/projects", icon: FolderKanban },
  { title: "AI Generated Clips", href: "/dashboard/clips", icon: Scissors },
  { title: "Pipeline Analytics", href: "/dashboard/analytics", icon: BarChart3 },
  { title: "Billing & Subscriptions", href: "/dashboard/billing", icon: CreditCard },
  { title: "Engine Settings", href: "/dashboard/settings", icon: Settings }
];

export function AppSidebar() {
  const pathname = usePathname();

  return (
    <aside className="hidden min-h-screen w-64 border-r border-neutral-900 bg-neutral-950/60 p-5 backdrop-blur-md lg:flex flex-col justify-between shrink-0 sticky top-0 self-start">
      <div className="space-y-8">
        {/* Branding Enclosure */}
        <div className="px-2">
          <Logo />
        </div>

        {/* Navigation Core Index Matrix */}
        <nav className="space-y-1">
          {items.map((item) => {
            // Evaluates exact roots or downstream child path extensions
            const isActive = 
              pathname === item.href || 
              (item.href !== "/dashboard" && pathname?.startsWith(item.href));

            return (
              <Link
                key={item.href}
                href={item.href}
                className={cn(
                  "flex items-center gap-3 rounded-lg px-3 py-2.5 text-xs font-semibold tracking-tight transition-all uppercase font-mono select-none border border-transparent",
                  isActive
                    ? "bg-neutral-900 border-neutral-800 text-emerald-400 shadow-inner"
                    : "text-neutral-400 hover:bg-neutral-900/50 hover:text-neutral-200"
                )}
              >
                <item.icon 
                  className={cn(
                    "h-4 w-4 shrink-0 transition-colors",
                    isActive ? "text-emerald-400" : "text-neutral-500 group-hover:text-neutral-300"
                  )} 
                />
                <span>{item.title}</span>
              </Link>
            );
          })}
        </nav>
      </div>

      {/* Infrastructure Node Health Status Box */}
      <div className="rounded-xl border border-neutral-900 bg-neutral-950/40 p-4 shadow-xl">
        <div className="flex items-center gap-2 mb-2.5">
          <div className="p-1.5 rounded-md bg-emerald-500/10 border border-emerald-500/20 text-emerald-400">
            <Cpu className="h-3.5 w-3.5 animate-pulse" />
          </div>
          <span className="text-xs font-bold text-neutral-200 font-mono uppercase tracking-tight">
            Compute Node Ready
          </span>
        </div>
        <p className="text-[11px] font-medium leading-relaxed text-neutral-400">
          FastAPI gateway context, active Redis queue clusters, and stateless ephemeral FFmpeg rendering frames are synchronized.
        </p>
      </div>
    </aside>
  );
}
