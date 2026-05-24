import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { analytics } from "@/lib/mock-data";

const channels: Array<{ channel: string; value: number }> = [
  { channel: "TikTok", value: 48 },
  { channel: "YouTube Shorts", value: 31 },
  { channel: "Instagram Reels", value: 16 },
  { channel: "X/Twitter", value: 5 }
];

export default function AnalyticsPage() {
  return (
    <main className="grid gap-6 p-4 sm:p-6 lg:p-8">
      <div>
        <h1 className="text-2xl font-semibold">Analytics</h1>
        <p className="mt-2 text-muted-foreground">Track clip generation, export velocity, and predicted performance.</p>
      </div>
      <section className="grid gap-4 md:grid-cols-4">
        {analytics.map((metric) => (
          <Card key={metric.label}>
            <CardHeader>
              <CardTitle className="text-sm text-muted-foreground">{metric.label}</CardTitle>
            </CardHeader>
            <CardContent>
              <p className="text-3xl font-semibold">{metric.value}</p>
              <p className="mt-2 text-sm text-primary">{metric.delta}</p>
            </CardContent>
          </Card>
        ))}
      </section>
      <Card>
        <CardHeader>
          <CardTitle>Export mix</CardTitle>
        </CardHeader>
        <CardContent className="grid gap-4">
          {channels.map(({ channel, value }) => (
            <div key={channel}>
              <div className="mb-2 flex justify-between text-sm">
                <span>{channel}</span>
                <span>{value}%</span>
              </div>
              <div className="h-3 overflow-hidden rounded-full bg-secondary">
                <div className="h-full rounded-full bg-primary" style={{ width: `${value}%` }} />
              </div>
            </div>
          ))}
        </CardContent>
      </Card>
    </main>
  );
}
