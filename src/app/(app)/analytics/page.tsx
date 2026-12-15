import Link from "next/link";
import { Card, CardContent } from "@/components/ui/card";
import { PageHeader } from "@/components/app/page-header";

/**
 * Legacy route retained for backward compatibility. The previous mock-data
 * dashboard fabricated engagement numbers and has been replaced: real
 * provider-backed analytics live at /dashboard/analytics.
 */
export default function AnalyticsPage() {
  return (
    <div className="space-y-6">
      <PageHeader
        title="Analytics"
        description="Performance reporting from connected publishing providers."
      />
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
