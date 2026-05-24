import { Loader2 } from "lucide-react";

export default function Loading() {
  return (
    <div className="w-full h-[calc(100vh-140px)] flex flex-col items-center justify-center rounded-xl border border-neutral-900 bg-neutral-950/20 backdrop-blur-md p-8 animate-in fade-in duration-300">
      
      {/* Centralized Hardware-Accelerated Loading Core */}
      <div className="relative flex items-center justify-center mb-5">
        {/* Radar Radiation Wave Rings */}
        <div className="absolute inset-0 rounded-full bg-emerald-500/5 animate-ping opacity-70 p-8" />
        <div className="absolute inset-2 rounded-full bg-emerald-500/10 animate-pulse opacity-40 p-6" />
        
        {/* Core Icon Wrapper Node */}
        <div className="p-4 rounded-2xl bg-neutral-900 border border-neutral-800 text-emerald-400 relative z-10 shadow-2xl shadow-emerald-500/5">
          <Loader2 className="h-6 w-6 animate-spin stroke-[2.25]" />
        </div>
      </div>

      {/* Infrastructure Status Information */}
      <div className="flex flex-col items-center text-center max-w-xs space-y-1.5">
        <span className="text-xs font-mono font-black uppercase tracking-widest text-neutral-200">
          Syncing Platform Node
        </span>
        <p className="text-[11px] font-medium leading-relaxed text-neutral-500 font-sans">
          Allocating execution memory loops, processing distributed cache records, and verifying secure infrastructure handshakes.
        </p>
      </div>

      {/* Bottom Horizontal Hardware Track Trace bar */}
      <div className="mt-8 w-32 h-1 overflow-hidden rounded-full bg-neutral-900 border border-neutral-800/60 p-0.5">
        <div className="h-full w-1/2 rounded-full bg-gradient-to-r from-emerald-500 to-teal-500 animate-[shimmer_1.5s_infinite_ease-in-out]" />
      </div>

    </div>
  );
}
