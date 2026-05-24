import Link from "next/link";
import { MoveLeft, HelpCircle, Terminal } from "lucide-react";
import { Button } from "@/components/ui/button";

export const metadata = {
  title: "404 - Resource Routing Matrix Failure",
  description: "The requested route address cannot be mapped to an active ClipForge processing engine endpoint.",
};

export default function NotFound() {
  return (
    <div className="min-h-screen bg-neutral-950 text-neutral-200 antialiased flex flex-col items-center justify-center selection:bg-emerald-500/20 selection:text-emerald-400 relative overflow-hidden">
      
      {/* Background Graphic Grid Alignment Overlays */}
      <div className="absolute inset-0 bg-[linear-gradient(to_right,#141722_1px,transparent_1px),linear-gradient(to_bottom,#141722_1px,transparent_1px)] bg-[size:4rem_4rem] [mask-image:radial-gradient(ellipse_60%_50%_at_50%_50%,#000_70%,transparent_100%)] opacity-30 pointer-events-none" />

      <main className="relative z-10 mx-auto max-w-md px-6 text-center flex flex-col items-center space-y-8">
        
        {/* Error Code Graphic Node */}
        <div className="flex flex-col items-center gap-2">
          <div className="p-3 rounded-xl bg-neutral-900 border border-neutral-800 text-amber-500 shadow-inner animate-pulse">
            <Terminal className="h-6 w-6" />
          </div>
          <span className="font-mono text-xs font-bold text-neutral-500 uppercase tracking-widest pt-2">
            HTTP Status: Code 404
          </span>
        </div>

        {/* Informational Message Typography Stack */}
        <div className="space-y-3">
          <h1 className="text-2xl sm:text-3xl font-black uppercase font-mono tracking-tight text-neutral-100">
            Route Resolution Failed
          </h1>
          <p className="text-xs sm:text-sm font-medium text-neutral-400 leading-relaxed max-w-sm mx-auto">
            The target URL matrix does not correspond to an active client dashboard page, automated webhook endpoint, or processing cluster node.
          </p>
        </div>

        {/* Adaptive Context-Safe Action Array Button Block */}
        <div className="flex flex-col sm:flex-row items-center justify-center gap-3 w-full pt-2">
          <Button 
            asChild
            variant="outline"
            className="w-full sm:w-auto font-mono font-bold text-xs h-10 tracking-tight border-neutral-800 bg-neutral-900/40 hover:bg-neutral-900 hover:text-white text-neutral-300 px-5 rounded-lg transition-all duration-200 group"
          >
            <Link href="/">
              <MoveLeft className="h-3.5 w-3.5 mr-2 transition-transform group-hover:-translate-x-0.5 text-neutral-500 group-hover:text-neutral-300" />
              <span>Return to Core Base</span>
            </Link>
          </Button>

          <Button 
            asChild
            className="w-full sm:w-auto font-mono font-bold text-xs h-10 tracking-tight bg-emerald-500 hover:bg-emerald-600 text-neutral-950 px-5 rounded-lg shadow-lg shadow-emerald-500/10 transition-all duration-200 border-none"
          >
            <Link href="/docs">
              <HelpCircle className="h-3.5 w-3.5 mr-2 shrink-0 opacity-80" />
              <span>Inspect API Matrix</span>
            </Link>
          </Button>
        </div>

        {/* System Ledger Metric Signature Block */}
        <div className="pt-6 border-t border-neutral-900/80 w-full text-[10px] font-mono text-neutral-600 font-bold uppercase tracking-wider">
          ClipForge Edge Node Gateway // 0x_NULL_PTR
        </div>

      </main>
    </div>
  );
}
