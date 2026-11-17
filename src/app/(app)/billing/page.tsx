import { AlertCircle, CreditCard, Gauge, ShieldCheck } from "lucide-react";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Progress } from "@/components/ui/progress";
import { createClient } from "@/lib/supabase/server";

export const dynamic = "force-dynamic";

const formatMinutes = (minutes: number) => {
  const safeMinutes = Math.max(0, Math.floor(minutes));
  if (safeMinutes < 60) return `${safeMinutes} min`;
  const hours = Math.floor(safeMinutes / 60);
  const remainder = safeMinutes % 60;
  return remainder ? `${hours} hr ${remainder} min` : `${hours} hr`;
};

export default async function BillingPage() {
  const supabase = await createClient();
  const { data: { user }, error: authError } = await supabase.auth.getUser();

  if (authError || !user) {
    return (
      <div className="space-y-6">
        <header className="space-y-1 px-1">
          <h2 className="text-xl font-black uppercase font-mono tracking-tight text-neutral-100">Usage & Billing</h2>
          <p className="text-xs text-neutral-400">View the plan and processing allocation attached to your account.</p>
        </header>
        <Card className="border-neutral-800 bg-neutral-950/40">
          <CardContent className="flex items-center gap-3 p-6 text-sm text-neutral-400">
            <AlertCircle className="h-4 w-4 shrink-0" />
            Sign in to view account usage.
          </CardContent>
        </Card>
      </div>
    );
  }

  const { data: profile, error: profileError } = await supabase
    .from("profiles")
    .select("plan, usage_quota_minutes, used_minutes, reserved_minutes")
    .eq("id", user.id)
    .maybeSingle();

  const rawUsage = profile?.used_minutes;
  const rawQuota = profile?.usage_quota_minutes;
  const rawReserved = profile?.reserved_minutes;
  const validUsage = typeof rawUsage === "number" && Number.isFinite(rawUsage) ? Math.max(0, rawUsage) : 0;
  const validReserved = typeof rawReserved === "number" && Number.isFinite(rawReserved) ? Math.max(0, rawReserved) : 0;
  const validQuota = typeof rawQuota === "number" && Number.isFinite(rawQuota) ? rawQuota : 0;
  const unlimited = validQuota <= 0;
  const remaining = unlimited ? null : Math.max(0, validQuota - validUsage - validReserved);
  const progress = unlimited ? 0 : Math.min(100, ((validUsage + validReserved) / Math.max(1, validQuota)) * 100);

  return (
    <div className="space-y-6">
      <header className="space-y-1 px-1">
        <h2 className="text-xl font-black uppercase font-mono tracking-tight text-neutral-100">Usage & Billing</h2>
        <p className="text-xs text-neutral-400">Live plan and processing allocation read from your ClipForge account profile.</p>
      </header>

      {profileError || !profile ? (
        <Card className="border-amber-500/20 bg-neutral-950/40">
          <CardContent className="flex items-start gap-3 p-6 text-sm text-neutral-300">
            <AlertCircle className="mt-0.5 h-4 w-4 shrink-0 text-amber-400" />
            <div>
              <p className="font-semibold">Usage profile unavailable</p>
              <p className="mt-1 text-xs text-neutral-500">Your authenticated profile could not be loaded. No usage or plan values are being substituted with demo data.</p>
            </div>
          </CardContent>
        </Card>
      ) : (
        <>
          <div className="grid gap-4 sm:grid-cols-3">
            <Card className="border-neutral-800 bg-neutral-950/40">
              <CardHeader className="flex flex-row items-center justify-between space-y-0 pb-2">
                <CardDescription className="text-xs uppercase tracking-wide">Current plan</CardDescription>
                <ShieldCheck className="h-4 w-4 text-neutral-500" />
              </CardHeader>
              <CardContent>
                <p className="text-2xl font-bold text-neutral-100">{profile.plan}</p>
                <p className="mt-1 text-xs text-neutral-500">Plan assigned to this account</p>
              </CardContent>
            </Card>
            <Card className="border-neutral-800 bg-neutral-950/40">
              <CardHeader className="flex flex-row items-center justify-between space-y-0 pb-2">
                <CardDescription className="text-xs uppercase tracking-wide">Usage recorded</CardDescription>
                <Gauge className="h-4 w-4 text-neutral-500" />
              </CardHeader>
              <CardContent>
                <p className="text-2xl font-bold tabular-nums text-neutral-100">{formatMinutes(validUsage)}</p>
                <p className="mt-1 text-xs text-neutral-500">Stored account usage counter</p>
              </CardContent>
            </Card>
            <Card className="border-neutral-800 bg-neutral-950/40">
              <CardHeader className="flex flex-row items-center justify-between space-y-0 pb-2">
                <CardDescription className="text-xs uppercase tracking-wide">Available allocation</CardDescription>
                <CreditCard className="h-4 w-4 text-neutral-500" />
              </CardHeader>
              <CardContent>
                <p className="text-2xl font-bold tabular-nums text-neutral-100">{unlimited ? "Unlimited" : formatMinutes(remaining ?? 0)}</p>
                <p className="mt-1 text-xs text-neutral-500">{unlimited ? "No finite quota configured" : `of ${formatMinutes(validQuota)} allocated`}</p>
              {!unlimited && validReserved > 0 && <p className="mt-1 text-xs text-amber-400">{formatMinutes(validReserved)} reserved by active jobs</p>}
              </CardContent>
            </Card>
          </div>

          <Card className="border-neutral-800 bg-neutral-950/40">
            <CardHeader>
              <CardTitle className="text-sm font-bold uppercase tracking-wide text-neutral-200">Processing allocation</CardTitle>
              <CardDescription className="text-xs text-neutral-500">Values are read directly from the authenticated profile record.</CardDescription>
            </CardHeader>
            <CardContent className="space-y-3">
              <div className="flex items-end justify-between gap-3 text-xs">
                <span className="text-neutral-400">Used or reserved against configured allocation</span>
                <span className="font-mono font-semibold tabular-nums text-neutral-200">{unlimited ? "No finite quota" : `${Math.round(progress)}%`}</span>
              </div>
              {!unlimited && <Progress value={progress} className="h-2" />}
              {remaining === 0 && (
                <p className="text-xs text-amber-400">No processing allocation remains. Minutes are either already used or reserved by active jobs, so new jobs will be blocked until reservations are released or the plan allocation changes.</p>
              )}
              <p className="text-xs leading-relaxed text-neutral-500">
                Each submitted job reserves the remaining finite allocation before processing. On completion, ClipForge charges the verified source duration rounded up to the next minute and releases the unused reservation. Failed jobs release their reservation without a usage charge.
              </p>
            </CardContent>
          </Card>
        </>
      )}
    </div>
  );
}
