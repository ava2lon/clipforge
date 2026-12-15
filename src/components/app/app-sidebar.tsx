"use client";

import Link from "next/link";
import { motion } from "framer-motion";
import { EASE_EMPHASIS, MOTION_DURATIONS } from "@/lib/motion";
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

type NavGroup = { label: string; items: NavItem[] };

const groups: NavGroup[] = [
  {
    label: "Create",
    items: [
      { title: "Overview", href: "/dashboard", icon: LayoutDashboard },
      { title: "Projects", href: "/dashboard/projects", icon: FolderKanban },
      { title: "Upload video", href: "/dashboard/upload", icon: Upload },
      { title: "Clips", href: "/dashboard/clips", icon: Scissors },
    ],
  },
  {
    label: "Produce",
    items: [
      { title: "Brand Kit", href: "/dashboard/brand-kit", icon: Palette },
      { title: "Content Agent", href: "/dashboard/agent", icon: Bot },
      { title: "Publishing", href: "/dashboard/publishing", icon: Send },
      { title: "Reviews", href: "/dashboard/reviews", icon: ClipboardCheck },
      { title: "Analytics", href: "/dashboard/analytics", icon: BarChart3 },
    ],
  },
  {
    label: "Manage",
    items: [
      { title: "Workspace & team", href: "/dashboard/workspace", icon: Users },
      { title: "Developers", href: "/dashboard/developers", icon: Code2 },
      { title: "Marketplace", href: "/dashboard/marketplace", icon: Store },
      { title: "Billing", href: "/billing", icon: CreditCard },
      { title: "Settings", href: "/dashboard/settings", icon: Settings },
    ],
  },
];

export function AppSidebar({ mobile = false }: { mobile?: boolean }) {
  const pathname = usePathname();

  return (
    <aside
      className={cn(
        "min-h-screen w-64 shrink-0 flex-col justify-between self-start sticky top-0 border-r border-border bg-background/80 p-4 backdrop-blur-md",
        mobile ? "flex w-full border-r-0" : "hidden lg:flex",
      )}
    >
      <div className="space-y-6">
        <div className="px-2 pt-1"><Logo /></div>
        <nav className="space-y-5" aria-label="Primary">
          {groups.map((group) => (
            <div key={group.label} className="space-y-1">
              <p className="px-3 text-[11px] font-semibold uppercase tracking-wider text-muted-foreground">
                {group.label}
              </p>
              {group.items.map((item) => {
                const isActive =
                  pathname === item.href ||
                  (item.href !== "/dashboard" && pathname?.startsWith(item.href));

                return (
                  <Link
                    key={item.href}
                    href={item.href}
                    aria-current={isActive ? "page" : undefined}
                    className={cn(
                      "relative flex select-none items-center gap-3 rounded-md px-3 py-2 text-sm font-medium transition-colors",
                      isActive
                        ? "bg-secondary text-foreground"
                        : "text-muted-foreground hover:bg-secondary/60 hover:text-foreground",
                    )}
                  >
                    {isActive ? (
                      <motion.span
                        aria-hidden
                        layoutId={mobile ? "sidebar-active-indicator-mobile" : "sidebar-active-indicator"}
                        transition={{ duration: MOTION_DURATIONS.normal, ease: EASE_EMPHASIS }}
                        className="absolute left-0 top-1/2 h-5 w-0.5 -translate-y-1/2 rounded-full bg-primary"
                      />
                    ) : null}
                    <item.icon className={cn("h-4 w-4 shrink-0", isActive ? "text-primary" : "text-muted-foreground")} />
                    <span>{item.title}</span>
                  </Link>
                );
              })}
            </div>
          ))}
        </nav>
      </div>
      <WorkspaceSwitcher />
    </aside>
  );
}
