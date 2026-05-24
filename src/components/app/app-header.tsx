import Link from "next/link";
import { Bell, Command, Menu, UploadCloud } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Logo } from "@/components/brand/logo";

export function AppHeader({ title }: { title: string }) {
  return (
    <header className="sticky top-0 z-10 border-b bg-background/70 px-4 py-4 backdrop-blur sm:px-6 lg:px-8">
      <div className="flex items-center justify-between gap-4">
        <div className="flex items-center gap-3">
          <div className="lg:hidden">
            <Logo />
          </div>
          <h1 className="hidden text-xl font-semibold lg:block">{title}</h1>
        </div>
        <div className="flex items-center gap-2">
          <Button variant="outline" size="sm" className="hidden sm:inline-flex">
            <Command className="h-4 w-4" /> Search
          </Button>
          <Button variant="outline" size="icon" aria-label="Notifications">
            <Bell className="h-4 w-4" />
          </Button>
          <Button asChild size="sm">
            <Link href="/upload">
              <UploadCloud className="h-4 w-4" /> Upload
            </Link>
          </Button>
          <Button variant="ghost" size="icon" className="lg:hidden" aria-label="Open menu">
            <Menu className="h-4 w-4" />
          </Button>
        </div>
      </div>
    </header>
  );
}
