import { Card, CardContent, CardHeader, CardTitle, CardDescription } from "@/components/ui/card";
import { TrendingUp, TrendingDown, Layers, BarChart4, Video, Clock } from "lucide-react";

// Strict structural data shapes mirroring upcoming production API contracts
interface AnalyticsMetric {
  label: string;
  value: string | number;
  delta: string;
  isPositive: boolean;
  icon: React.ComponentType<{ className?: string }>;
}

const mockAnalyticsData: AnalyticsMetric[] = [
  { label: "Total Video Ingested", value: "1,424 hrs", delta: "+12.4%", isPositive: true, icon: Video },
  { label: "Clips Generated", value: "12,842", delta: "+24.8%", isPositive: true, icon: Layers },
  { label: "Mean Render Velocity", value: "42.5s", delta: "-8.2%", isPositive: true, icon: Clock },
  { label: "Avg Virality Index", value: "84.6%", delta: "+3.1%", isPositive: true, icon: BarChart4 },
];

const channels: Array<{ channel: string; value: number; color: string }> = [
  { channel: "TikTok Direct Distribution", value: 48, color: "bg-emerald-500" },
  { channel: "YouTube Shorts Synced", value: 31, color: "bg-teal-500" },
  { channel: "Instagram Reels Pipeline", value: 16, color: "bg-cyan-500" },
  { channel: "X / Twitter Media Output", value: 5, color: "bg-sky-500" }
];

export default function AnalyticsPage() {
  return (
    <div className="space-y-6">
      {/* Contextual Header Metadata Group */}
      <div className="flex flex-col gap-1 px-1">
        <h2 className="text-xl font-black uppercase font-mono tracking-tight text-neutral-100">
          Engine Analytics
        </h2>
        <p className="text-xs font-medium text-neutral-400">
          Track clip synthesis rates, stateless compute cluster frame render periods, and programmatic virality index scoring models.
        </p>
      </div>

      {/* Analytics Metric Cards Grid Dashboard */}
      <section className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
        {mockAnalyticsData.map((metric) => {
          const IconComponent = metric.icon;
          return (
            <Card key={metric.label} className="bg-neutral-950/40 border-neutral-800 backdrop-blur-sm flex flex-col justify-between group hover:border-neutral-700 transition-colors duration-200">
              <CardHeader className="flex flex-row items-center justify-between space-y-0 p-4 pb-2">
                <span className="text-[11px] font-bold font-mono tracking-tight uppercase text-neutral-400">
                  {metric.label}
                </span>
                <div className="p-1.5 rounded-md bg-neutral-900 border border-neutral-800 text-neutral-400 group-hover:text-emerald-400 transition-colors">
                  <IconComponent className="h-3.5 w-3.5 shrink-0" />
                </div>
              </CardHeader>
              <CardContent className="p-4 pt-0">
                <span className="text-2xl font-black tracking-tight text-neutral-100">
                  {metric.value}
                </span>
                <div className="flex items-center gap-1.5 mt-1.5 font-mono text-[10px]">
                  {metric.isPositive ? (
                    <TrendingUp className="h-3 w-3 text-emerald-400 shrink-0" />
                  ) : (
                    <TrendingDown className="h-3 w-3 text-rose-400 shrink-0" />
                  )}
                  <span className={metric.isPositive ? "text-emerald-400 font-bold" : "text-rose-400 font-bold"}>
                    {metric.delta}
                  </span>
                  <span className="text-neutral-500 font-sans font-medium">vs prior cycle</span>
                </div>
              </CardContent>
            </Card>
          );
        })}
      </section>

      {/* Linear Charting Stack Section */}
      <Card className="bg-neutral-950/40 border-neutral-800 backdrop-blur-sm">
        <CardHeader className="p-6 pb-4 border-b border-neutral-900 bg-neutral-900/10">
          <CardTitle className="text-sm font-bold uppercase font-mono tracking-tight text-neutral-200">
            Export Target Density Mix
          </CardTitle>
          <CardDescription className="text-xs font-medium text-neutral-500 mt-1">
            Proportional share of rendered short-form video files dispatched across social destination pipelines.
          </CardDescription>
        </CardHeader>
        
        <CardContent className="p-6 grid gap-5">
          {channels.map(({ channel, value, color }) => (
            <div key={channel} className="group">
              <div className="mb-2 flex justify-between items-end font-mono text-xs">
                <span className="text-neutral-400 font-semibold group-hover:text-neutral-200 transition-colors">
                  {channel}
                </span>
                <span className="text-neutral-300 font-bold bg-neutral-900 px-2 py-0.5 rounded border border-neutral-800 text-[11px]">
                  {value}%
                </span>
              </div>
              {/* Outer Rail Track Frame */}
              <div className="h-2 w-full overflow-hidden rounded-md bg-neutral-900 border border-neutral-800/40 p-0.5">
                {/* Hardware-Accelerated Dynamic Loading Fill Indicator */}
                <div 
                  className={`h-full rounded-sm transition-all duration-500 ease-out shadow-sm ${color}`}
                  style={{ width: `${value}%` }} 
                />
              </div>
            </div>
          ))}
        </CardContent>
      </Card>
    </div>
  );
}
