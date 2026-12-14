import { Clapperboard } from "lucide-react";
import { cn } from "@/lib/utils";

export function Logo({ className }: { className?: string }) {
  return (
    <div className={cn("flex items-center gap-2.5 select-none", className)}>
      <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-lg bg-gradient-to-br from-emerald-400 to-teal-600 text-neutral-950 shadow-md shadow-emerald-500/20 ring-1 ring-emerald-300/30">
        <Clapperboard className="h-4.5 w-4.5 stroke-[2.25]" aria-hidden="true" />
      </div>
      <div className="leading-none flex flex-col gap-1">
        <span className="font-bold text-[15px] tracking-tight text-neutral-50">
          ClipForge
        </span>
        <span className="text-[9px] font-semibold tracking-[0.18em] font-mono text-neutral-500 uppercase">
          AI Video Studio
        </span>
      </div>
    </div>
  );
}
