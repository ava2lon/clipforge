import { Clapperboard } from "lucide-react";
import { cn } from "@/lib/utils";

export function Logo({ className }: { className?: string }) {
  return (
    <div className={cn("flex items-center gap-2", className)}>
      <div className="flex h-9 w-9 items-center justify-center rounded-md bg-primary text-primary-foreground">
        <Clapperboard className="h-5 w-5" />
      </div>
      <div className="leading-tight">
        <p className="font-semibold">ClipForge AI</p>
        <p className="text-xs text-muted-foreground">Viral clip engine</p>
      </div>
    </div>
  );
}
