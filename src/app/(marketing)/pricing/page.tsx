import Link from "next/link";
import { Check, ShieldCheck, Zap, HelpCircle } from "lucide-react";
import { Card, CardContent, CardHeader, CardTitle, CardDescription, CardFooter } from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";
import { createClient } from "@/lib/supabase/server";
import { formatMinorUnits } from "@/lib/billing/policy";

export const metadata = {
  title: "Compute Tier Pricing | ClipForge",
  description: "Scale from single-creator automation instances into high-throughput parallel agency cluster setups with clear usage billing models.",
};

export default async function PricingPage() {
  let plans: any[] = [];
  try {
    const supabase = await createClient();
    const { data, error } = await supabase.from("billing_plans").select("*").eq("is_active", true).eq("kind", "subscription").order("sort_order", { ascending: true });
    if (!error) plans = (data ?? []) as any[];
  } catch { plans = []; }
  const pricingPlans = plans.map((plan: any) => {
    const monthly = typeof plan.price_monthly_minor === "number";
    const price = monthly ? (() => { try { return formatMinorUnits(plan.price_monthly_minor, plan.currency); } catch { return "—"; } })() : "Not yet priced";
    const minutes = plan.entitlements?.monthly_processing_minutes;
    const annual = typeof plan.price_annual_minor === "number" ? (() => { try { return formatMinorUnits(plan.price_annual_minor, plan.currency); } catch { return null; } })() : null;
    return {
      name: plan.name,
      price,
      limitLabel: `${minutes === null ? "Unlimited processing minutes" : typeof minutes === "number" ? `${minutes} processing minutes / month` : "See entitlements in billing"}${annual ? ` · ${annual} / year` : ""}`,
      isPopular: plan.key === "professional",
      features: [...(plan.features ?? [])],
      ctaLabel: monthly ? "Manage subscription" : "View billing",
    };
  });
  return (
    <div className="min-h-screen bg-neutral-950 text-neutral-200 antialiased selection:bg-emerald-500/20 selection:text-emerald-400">
      <main className="mx-auto max-w-7xl px-4 py-20 sm:px-6 lg:px-8 space-y-16">
        
        {/* Strategy Price Header Group */}
        <div className="flex flex-col items-center text-center gap-3 max-w-3xl mx-auto border-b border-neutral-900 pb-12">
          <div className="flex items-center gap-2 text-emerald-400 font-mono text-xs font-bold uppercase tracking-widest">
            <Zap className="h-4 w-4" />
            <span>On-Demand Resource Scaling</span>
          </div>
          <h1 className="text-3xl sm:text-4xl font-black uppercase font-mono tracking-tight text-neutral-100">
            Plans for every clipping workload
          </h1>
          <p className="text-sm sm:text-base font-medium text-neutral-400 leading-relaxed">
            Start with local creator automation profiles, then scale smoothly into high-throughput container clusters and team accounts.
          </p>
        </div>

        {/* Pricing Architecture Stream Grid */}
        {pricingPlans.length === 0 && (
          <div className="rounded-xl border border-amber-500/20 bg-neutral-950/40 p-6 text-center text-sm text-neutral-300">
            Pricing plans are not available yet. Prices are configured by an administrator in billing settings and are never estimated here.
          </div>
        )}
        <div className="grid gap-6 sm:grid-cols-2 lg:grid-cols-4 items-stretch">
          {pricingPlans.map((tier) => (
            <Card 
              key={tier.name} 
              className={`bg-neutral-950/40 border backdrop-blur-sm flex flex-col justify-between transition-all duration-300 shadow-2xl relative ${
                tier.isPopular 
                  ? "border-emerald-500/40 bg-neutral-950/80 ring-1 ring-emerald-500/20" 
                  : "border-neutral-800 hover:border-neutral-700"
              }`}
            >
              {/* Highlight Ribbon Tag for Conversion Maximization */}
              {tier.isPopular && (
                <div className="absolute -top-3 left-1/2 -translate-x-1/2">
                  <Badge className="bg-emerald-500 text-neutral-950 font-mono font-black text-[9px] uppercase tracking-widest px-2.5 py-0.5 rounded shadow-lg shadow-emerald-500/20 hover:bg-emerald-400 border-none">
                    Recommended Target
                  </Badge>
                </div>
              )}

              <CardHeader className="p-6 pb-4 space-y-1.5">
                <span className="text-xs font-black uppercase font-mono text-neutral-400 tracking-wider">
                  {tier.name}
                </span>
                <div className="flex items-baseline gap-1 pt-1">
                  <span className="text-3xl font-black text-neutral-100 tracking-tight">{tier.price}</span>
                  {tier.price !== "Not yet priced" && (
                    <span className="text-neutral-500 text-xs font-mono">/ mo</span>
                  )}
                </div>
                <CardDescription className="text-[11px] font-mono font-bold text-neutral-500 uppercase tracking-tight pt-1">
                  {tier.limitLabel}
                </CardDescription>
              </CardHeader>

              <CardContent className="p-6 pt-0 pb-6 flex-grow">
                <div className="border-t border-neutral-900/60 my-4" />
                <ul className="space-y-3">
                  {tier.features.map((feat) => (
                    <li key={feat} className="flex items-start gap-2.5 text-xs text-neutral-400 font-medium">
                      <Check className={`h-4 w-4 shrink-0 mt-0.5 ${tier.isPopular ? "text-emerald-400" : "text-neutral-600"}`} />
                      <span className="leading-relaxed">{feat}</span>
                    </li>
                  ))}
                </ul>
              </CardContent>

              <CardFooter className="p-6 pt-0">
                <Link
                  href="/billing"
                  className={`w-full font-bold text-xs h-10 tracking-tight transition-all duration-200 flex items-center justify-center rounded-md ${
                    tier.isPopular
                      ? "bg-emerald-500 hover:bg-emerald-600 text-neutral-950 shadow-lg shadow-emerald-500/10 border-none"
                      : "border border-neutral-800 bg-neutral-900/20 hover:bg-neutral-900 hover:text-white text-neutral-300"
                  }`}
                >
                  {tier.ctaLabel}
                </Link>
              </CardFooter>
            </Card>
          ))}
        </div>

        {/* Informative Billing Warning Infrastructure Callout */}
        <div className="flex flex-col sm:flex-row items-center justify-between gap-4 p-5 rounded-xl border border-neutral-900 bg-neutral-950/20 max-w-4xl mx-auto">
          <div className="flex items-center gap-3">
            <div className="p-2 rounded-lg bg-neutral-900 border border-neutral-800 text-neutral-400">
              <HelpCircle className="h-4 w-4" />
            </div>
            <div className="flex flex-col text-left">
              <span className="text-xs font-bold text-neutral-200 font-mono uppercase">Need dedicated transcode setups?</span>
              <span className="text-[11px] text-neutral-500 font-medium">We support customized on-prem cluster routing configurations and self-hosted worker node synchronization layers.</span>
            </div>
          </div>
          <Link 
            href="/docs" 
            className="text-xs font-mono font-bold text-neutral-400 hover:text-emerald-400 transition-colors bg-neutral-900 border border-neutral-800 px-4 py-2 rounded-lg shrink-0"
          >
            Review Cluster Docs
          </Link>
        </div>

      </main>
    </div>
  );
}
