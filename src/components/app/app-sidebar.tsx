"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import {
  BarChart3,
  Bot,
  ClipboardCheck,
  CreditCard,
  Code2,
  FolderKanban,
  LayoutDashboard,
  Palette,
  Scissors,
  Send,
  Settings,
  Store,
  Upload,
  Users,
} from "lucide-react";
import { Logo } from "@/components/brand/logo";
import { WorkspaceSwitcher } from "@/components/app/workspace-switcher";
import { cn } from "@/lib/utils";

type NavItem = {
  title: string;
  href: string;
  icon: React.ComponentType<{ className?: string }>;
};

const items: NavItem[] = [
  { title: "Dashboard Overview", href: "/dashboard", icon: LayoutDashboard },
  { title: "Projects", href: "/dashboard/projects", icon: FolderKanban },
  { title: "Video Ingestion", href: "/dashboard/upload", icon: Upload },
  { title: "AI Generated Clips", href: "/dashboard/clips", icon: Scissors },
  { title: "Brand Kit", href: "/dashboard/brand-kit", icon: Palette },
  { title: "Publishing", href: "/dashboard/publishing", icon: Send },
  { title: "Content Agent", href: "/dashboard/agent", icon: Bot },
  { title: "Analytics", href: "/dashboard/analytics", icon: BarChart3 },
  { title: "Workspace", href: "/dashboard/workspace", icon: Users },
  { title: "Reviews", href: "/dashboard/reviews", icon: ClipboardCheck },
  { title: "Developers", href: "/dashboard/developers", icon: Code2 },
  { title: "Marketplace", href: "/dashboard/marketplace", icon: Store },
  { title: "Billing", href: "/billing", icon: CreditCard },
  { title: "Engine Settings", href: "/dashboard/settings", icon: Settings },
];

export function AppSidebar() {
  const pathname = usePathname();

  return (
    <aside className="hidden min-h-screen w-64 shrink-0 flex-col justify-between self-start sticky top-0 border-r border-neutral-900 bg-neutral-950/60 p-5 backdrop-blur-md lg:flex">
      <div className="space-y-8">
        <div className="px-2"><Logo /></div>
        <nav className="space-y-1">
          {items.map((item) => {
            const isActive =
              pathname === item.href ||
              (item.href !== "/dashboard" && pathname?.startsWith(item.href));

            return (
              <Link
                key={item.href}
                href={item.href}
                className={cn(
                  "flex select-none items-center gap-3 rounded-lg border border-transparent px-3 py-2.5 text-xs font-mono font-semibold uppercase tracking-tight transition-all",
                  isActive
                    ? "border-neutral-800 bg-neutral-900 text-emerald-400 shadow-inner"
                    : "text-neutral-400 hover:bg-neutral-900/50 hover:text-neutral-200",
                )}
              >
                <item.icon className={cn(
                  "h-4 w-4 shrink-0 transition-colors",
                  isActive ? "text-emerald-400" : "text-neutral-500 group-hover:text-neutral-300",
                )} />
                <span>{item.title}</span>
              </Link>
            );
          })}
        </nav>
      </div>
      <WorkspaceSwitcher />
    </aside>
  );
}
