import { AlertCircle } from "lucide-react";
import { Card, CardContent } from "@/components/ui/card";
import { createClient } from "@/lib/supabase/server";
import { BillingDashboard } from "@/features/billing/billing-dashboard";

export const dynamic = "force-dynamic";

export default async function BillingPage() {
  const supabase = await createClient();
  const { data: { user }, error: authError } = await supabase.auth.getUser();
  if (authError || !user) {
    return (
      <div className="space-y-6">
        <header className="space-y-1 px-1">
          <h2 className="text-xl font-black uppercase font-mono tracking-tight text-neutral-100">Usage &amp; Billing</h2>
          <p className="text-xs text-neutral-400">Sign in to view your subscription, entitlements and usage.</p>
        </header>
        <Card className="border-neutral-800 bg-neutral-950/40"><CardContent className="flex items-center gap-3 p-6 text-sm text-neutral-400"><AlertCircle className="h-4 w-4 shrink-0" /> Sign in to view account usage and billing.</CardContent></Card>
      </div>
    );
  }
  return <BillingDashboard />;
}
