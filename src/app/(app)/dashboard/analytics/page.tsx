import Link from "next/link";
import { BarChart3, Clock3, Database, Info } from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";

const unavailableMetrics = [
  {
    title: "Published posts",
    description: "No provider-backed publish records are available.",
    source: "Source: publishing records · Not connected",
  },
  {
    title: "Engagement performance",
    description: "Views, likes, comments, shares, and watch-time are not being ingested.",
    source: "Source: platform analytics APIs · Not configured",
  },
  {
    title: "Audience trends",
    description: "Audience and retention trends will appear after provider analytics sync is enabled.",
    source: "Source: platform analytics APIs · Not configured",
  },
];

export default function AnalyticsPage() {
  return (
    <div className="space-y-6">
      <header className="flex flex-wrap items-start justify-between gap-3">
        <div className="space-y-1 px-1">
          <h1 className="text-xl font-black uppercase font-mono tracking-tight text-neutral-100">Analytics</h1>
          <p className="text-xs font-medium text-neutral-400">
            Performance reporting from connected publishing providers.
          </p>
        </div>
        <Badge variant="outline" className="border-neutral-700 text-neutral-400">Data unavailable</Badge>
      </header>

      <Card className="border-amber-500/20 bg-amber-500/5">
        <CardContent className="flex items-start gap-3 p-5">
          <Info className="mt-0.5 h-4 w-4 shrink-0 text-amber-300" />
          <div className="space-y-1">
            <p className="text-sm font-semibold text-amber-200">No provider analytics are being reported</p>
            <p className="text-xs leading-relaxed text-neutral-400">
              ClipForge does not yet have a verified publishing and analytics ingestion pipeline.
              No engagement figures, trend lines, rankings, or estimated performance values are fabricated here.
            </p>
          </div>
        </CardContent>
      </Card>

      <div className="grid gap-4 lg:grid-cols-3">
        {unavailableMetrics.map((metric) => (
          <Card key={metric.title} className="border-neutral-800 bg-neutral-950/40">
            <CardHeader className="pb-3">
              <div className="flex items-center gap-2 text-neutral-500">
                <BarChart3 className="h-4 w-4" />
                <CardTitle className="text-sm text-neutral-200">{metric.title}</CardTitle>
              </div>
              <CardDescription className="text-xs leading-relaxed">{metric.description}</CardDescription>
            </CardHeader>
            <CardContent className="space-y-3">
              <p className="text-2xl font-semibold tracking-tight text-neutral-600">—</p>
              <p className="text-[10px] text-neutral-500">{metric.source}</p>
              <div className="flex items-center gap-2 text-[10px] text-neutral-500">
                <Clock3 className="h-3 w-3" /> Freshness: unavailable
              </div>
            </CardContent>
          </Card>
        ))}
      </div>

      <Card className="border-neutral-800 bg-neutral-950/40">
        <CardHeader>
          <div className="flex items-center gap-2">
            <Database className="h-4 w-4 text-neutral-500" />
            <CardTitle className="text-sm text-neutral-200">Data readiness</CardTitle>
          </div>
          <CardDescription className="text-xs text-neutral-500">
            Analytics becomes available only after a provider account is authorized, a post is successfully published,
            and the platform returns measurable post-level insights.
          </CardDescription>
        </CardHeader>
        <CardContent className="flex flex-wrap items-center justify-between gap-3">
          <div className="space-y-1 text-xs text-neutral-400">
            <p>Publishing connection records are visible in Settings.</p>
            <p>Publishing, scheduling, and provider sync are not enabled yet.</p>
          </div>
          <Link href="/dashboard/settings" className="text-xs font-semibold text-emerald-300 underline underline-offset-4 hover:text-emerald-200">
            View publishing status
          </Link>
        </CardContent>
      </Card>
    </div>
  );
}
