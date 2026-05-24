import Link from "next/link";
import {
  BarChart3,
  CreditCard,
  FolderKanban,
  Gauge,
  LayoutDashboard,
  Scissors,
  Settings,
  Upload
} from "lucide-react";
import { Logo } from "@/components/brand/logo";
import type { NavItem } from "@/types/navigation";

const items: NavItem[] = [
  { title: "Dashboard", href: "/dashboard", icon: LayoutDashboard },
  { title: "Upload", href: "/upload", icon: Upload },
  { title: "Projects", href: "/projects/prj_83x9", icon: FolderKanban },
  { title: "AI Clips", href: "/clips", icon: Scissors },
  { title: "Analytics", href: "/analytics", icon: BarChart3 },
  { title: "Billing", href: "/billing", icon: CreditCard },
  { title: "Settings", href: "/settings", icon: Settings }
];

export function AppSidebar() {
  return (
    <aside className="hidden min-h-screen w-72 border-r bg-background/55 p-5 backdrop-blur lg:block">
      <Logo />
      <nav className="mt-8 grid gap-1">
        {items.map((item) => (
          <Link
            key={item.href}
            href={item.href}
            className="flex items-center gap-3 rounded-md px-3 py-2.5 text-sm text-muted-foreground transition-colors hover:bg-secondary hover:text-foreground"
          >
            <item.icon className="h-4 w-4" />
            {item.title}
          </Link>
        ))}
      </nav>
      <div className="mt-8 rounded-lg border bg-secondary/40 p-4">
        <Gauge className="mb-3 h-5 w-5 text-primary" />
        <p className="text-sm font-medium">CPU worker ready</p>
        <p className="mt-1 text-xs leading-5 text-muted-foreground">
          FastAPI gateway, Redis queue, and stateless FFmpeg workers are modeled for deployment.
        </p>
      </div>
    </aside>
  );
}
