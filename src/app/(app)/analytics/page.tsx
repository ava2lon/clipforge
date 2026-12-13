import Link from "next/link";
import { Card, CardContent } from "@/components/ui/card";

/**
 * Legacy route retained for backward compatibility. The previous mock-data
 * dashboard fabricated engagement numbers and has been replaced: real
 * provider-backed analytics live at /dashboard/analytics.
 */
export default function AnalyticsPage() {
  return (
    <div className="space-y-6">
      <header className="flex flex-col gap-1 px-1">
        <h2 className="text-xl font-black uppercase font-mono tracking-tight text-neutral-100">Engine Analytics</h2>
        <p className="text-xs font-medium text-neutral-400">Performance reporting from connected publishing providers.</p>
      </header>
      <Card className="border-amber-500/20 bg-amber-500/5">
        <CardContent className="space-y-2 p-5">
          <p className="text-sm font-semibold text-amber-200">This legacy page no longer shows mock data</p>
          <p className="text-xs leading-relaxed text-neutral-400">
            Real analytics (views, likes, comments, shares) are available in the{" "}
            <Link href="/dashboard/analytics" className="underline">dashboard analytics</Link> after publishing
            through a configured provider. No estimated figures are displayed.
          </p>
        </CardContent>
      </Card>
    </div>
  );
}
