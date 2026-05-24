import { CheckCircle2, ShieldCheck, CreditCard, Layers } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle, CardDescription, CardFooter } from "@/components/ui/card";
import { Progress } from "@/components/ui/progress";

interface PlanTier {
  name: string;
  limitLabel: string;
  priceLabel: string;
  features: string[];
}

// Inverted or safely mocked payload schema mirroring production Stripe data contracts
const mockPlanUsage = {
  plan: "Creator",
  usedMinutes: 420,
  includedMinutes: 600,
  renewalDate: "June 14, 2026"
};

const tiers: PlanTier[] = [
  { name: "Free", priceLabel: "$0", limitLabel: "30 mins / mo", features: ["Single thread ingest", "Standard kinetic captions", "Basic rendering frames"] },
  { name: "Creator", priceLabel: "$29", limitLabel: "10 hours / mo", features: ["Faster-Whisper pipelines", "Dynamic emoji alignment", "720p output matrices"] },
  { name: "Pro", priceLabel: "$99", limitLabel: "50 hours / mo", features: ["Stateless core concurrency", "Prioritized Redis queues", "Full 1080p uncompressed frames"] },
  { name: "Agency", priceLabel: "$299", limitLabel: "Unlimited hours", features: ["Dedicated execution clusters", "Custom model fine-tuning", "Automated webhook array dispatch"] }
];

export default function BillingPage() {
  // Safe extraction wrapper to completely isolate division-by-zero crashes
  const computeProgressValue = (used: number, total: number): number => {
    if (!total || total <= 0) return 100; // Graceful complete-bar state for unlimited pools
    return Math.min(Math.max((used / total) * 100, 0), 100);
  };

  const progressPercent = computeProgressValue(mockPlanUsage.usedMinutes, mockPlanUsage.includedMinutes);

  return (
    <div className="space-y-6">
      {/* Contextual Header Metadata Group */}
      <div className="flex flex-col gap-1 px-1">
        <h2 className="text-xl font-black uppercase font-mono tracking-tight text-neutral-100">
          Usage Metering & Billing
        </h2>
        <p className="text-xs font-medium text-neutral-400">
          Manage secure Stripe subscription sessions, active pipeline compute limits, and ongoing cluster utilization indexes.
        </p>
      </div>

      {/* Primary Usage Consumption Card Matrix */}
      <Card className="bg-neutral-950/40 border-neutral-800 backdrop-blur-sm shadow-xl">
        <CardHeader className="p-6 pb-4 border-b border-neutral-900 bg-neutral-900/10 flex flex-col sm:flex-row sm:items-center sm:justify-between gap-4">
          <div>
            <div className="flex items-center gap-2">
              <span className="text-xs font-bold font-mono tracking-tight uppercase text-neutral-500">Subscription Anchor</span>
              <span className="bg-emerald-500/10 text-emerald-400 border border-emerald-500/20 px-2 py-0.5 rounded text-[10px] font-mono uppercase font-bold tracking-wider">
                {mockPlanUsage.plan} Tier Active
              </span>
            </div>
            <CardTitle className="text-base font-bold text-neutral-200 mt-2 font-mono uppercase">
              Current Cycle Allocation
            </CardTitle>
          </div>
          <div className="text-xs text-neutral-500 font-mono sm:text-right">
            <span>Cycle resets on: </span>
            <span className="text-neutral-300 font-bold">{mockPlanUsage.renewalDate}</span>
          </div>
        </CardHeader>

        <CardContent className="p-6 space-y-4">
          <div className="flex justify-between items-end font-mono text-xs">
            <span className="text-neutral-400 font-medium flex items-center gap-2">
              <Layers className="h-3.5 w-3.5 text-neutral-500" />
              Ingestion Quota Used
            </span>
            <span className="text-neutral-200 font-bold bg-neutral-900 px-2 py-0.5 rounded border border-neutral-800">
              {mockPlanUsage.usedMinutes} / {mockPlanUsage.includedMinutes > 0 ? `${mockPlanUsage.includedMinutes} mins` : "∞"}
            </span>
          </div>

          {/* Secure hardware-accelerated atomic tracking line wrapper */}
          <Progress value={progressPercent} className="h-2.5" />

          <p className="text-[11px] leading-relaxed text-neutral-500 max-w-xl font-medium">
            Compute workers decrement allocation balances based on the raw aggregate length of processed video files. Overshoots will queue job pipelines behind safe failure flags until account upgrades resolve limits.
          </p>
        </CardContent>
      </Card>

      {/* Subscription Tiers Grid Configuration */}
      <div className="flex flex-col gap-3 px-1 pt-2">
        <h3 className="text-xs font-black uppercase font-mono tracking-wider text-neutral-400">
          Available Subscription Profiles
        </h3>
      </div>
      
      <section className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
        {tiers.map((tier) => {
          const isCurrentPlan = tier.name === mockPlanUsage.plan;

          return (
            <Card 
              key={tier.name} 
              className={`bg-neutral-950/40 borderbackdrop-blur-sm flex flex-col justify-between group transition-all duration-300 ${
                isCurrentPlan 
                  ? "border-emerald-500/40 shadow-emerald-500/5 shadow-lg bg-neutral-950/80" 
                  : "border-neutral-800 hover:border-neutral-700 shadow-xl"
              }`}
            >
              <CardHeader className="p-5 pb-3 space-y-1">
                <div className="flex justify-between items-start">
                  <span className="text-sm font-black uppercase font-mono text-neutral-200 tracking-tight">
                    {tier.name}
                  </span>
                  {isCurrentPlan && (
                    <ShieldCheck className="h-4 w-4 text-emerald-400 shrink-0" />
                  )}
                </div>
                <div className="pt-2 flex items-baseline gap-1">
                  <span className="text-2xl font-black text-neutral-100">{tier.priceLabel}</span>
                  <span className="text-neutral-500 text-xs font-mono">/ month</span>
                </div>
                <span className="block text-[11px] font-mono font-bold text-neutral-400 uppercase tracking-tight pt-1">
                  {tier.limitLabel}
                </span>
              </CardHeader>

              {/* Individual Feature Validation Array Blocks */}
              <CardContent className="p-5 pt-0 pb-4 flex-grow">
                <div className="border-t border-neutral-900/60 my-3" />
                <ul className="space-y-2.5">
                  {tier.features.map((feat) => (
                    <li key={feat} className="flex items-start gap-2 text-xs text-neutral-400 font-medium">
                      <CheckCircle2 className={`h-3.5 w-3.5 shrink-0 mt-0.5 ${isCurrentPlan ? "text-emerald-400" : "text-neutral-600"}`} />
                      <span className="leading-normal">{feat}</span>
                    </li>
                  ))}
                </ul>
              </CardContent>

              <CardFooter className="p-5 pt-0">
                <Button 
                  variant={isCurrentPlan ? "secondary" : "outline"} 
                  className={`w-full font-bold text-xs h-9 tracking-tight transition-all ${
                    isCurrentPlan 
                      ? "bg-neutral-900 border-neutral-800 text-emerald-400 hover:bg-neutral-800 shadow-inner"
                      : "border-neutral-800 bg-neutral-900/10 hover:bg-neutral-900 hover:text-white text-neutral-300"
                  }`}
                >
                  {isCurrentPlan ? "Active Compute Tier" : `Provision ${tier.name}`}
                </Button>
              </CardFooter>
            </Card>
          );
        })}
      </section>
    </div>
  );
}
