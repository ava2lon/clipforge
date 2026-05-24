import { Clapperboard } from "lucide-react";
import { cn } from "@/lib/utils";

export function Logo({ className }: { className?: string }) {
  return (
    <div className={cn("flex items-center gap-2.5 select-none pointer-events-auto", className)}>
      {/* Icon Enclosure Shield with Micro-Accent Borders */}
      <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-lg bg-gradient-to-br from-emerald-500 to-teal-600 text-neutral-950 shadow-md shadow-emerald-500/10">
        <Clapperboard className="h-4.5 w-4.5 stroke-[2.25]" />
      </div>
      
      {/* Brand Nomenclature Metrics */}
      <div className="leading-none flex flex-col gap-0.5">
        <span className="font-black text-sm tracking-tight text-neutral-100 uppercase">
          Mercā
        </span>
        <span className="text-[10px] font-bold tracking-wider font-mono text-neutral-500 uppercase">
          Video Engine
        </span>
      </div>
    </div>
  );
}
