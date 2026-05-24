import { Activity, Clock, Database, Scissors } from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Progress } from "@/components/ui/progress";
import { analytics, clips, jobs, planUsage, projects } from "@/lib/mock-data";
import { formatMinutes } from "@/lib/utils";

export function DashboardOverview() {
  return (
    <main className="grid gap-6 p-4 sm:p-6 lg:p-8">
      <section className="grid gap-4 md:grid-cols-4">
        {analytics.map((item) => (
          <Card key={item.label}>
            <CardHeader className="pb-2">
              <CardTitle className="text-sm text-muted-foreground">{item.label}</CardTitle>
            </CardHeader>
            <CardContent>
              <div className="flex items-end justify-between">
                <span className="text-3xl font-semibold">{item.value}</span>
                <Badge variant="outline">{item.delta}</Badge>
              </div>
            </CardContent>
          </Card>
        ))}
      </section>

      <section className="grid gap-6 xl:grid-cols-[1.1fr_0.9fr]">
        <Card>
          <CardHeader>
            <CardTitle>Active jobs</CardTitle>
          </CardHeader>
          <CardContent className="grid gap-4">
            {jobs.map((job) => {
              const project = projects.find((item) => item.id === job.project_id);

              return (
                <div key={job.id} className="rounded-md border bg-background/35 p-4">
                  <div className="mb-3 flex items-center justify-between gap-3">
                    <div>
                      <p className="font-medium">{project?.title}</p>
                      <p className="text-sm text-muted-foreground">{job.stage}</p>
                    </div>
                    <Badge>{job.status}</Badge>
                  </div>
                  <Progress value={job.progress} />
                  <p className="mt-2 text-xs text-muted-foreground">
                    ETA {Math.ceil(job.eta_seconds / 60)} minutes
                  </p>
                </div>
              );
            })}
          </CardContent>
        </Card>

        <Card>
          <CardHeader>
            <CardTitle>Usage quota</CardTitle>
          </CardHeader>
          <CardContent className="grid gap-5">
            <div>
              <div className="mb-2 flex justify-between text-sm">
                <span>{planUsage.plan} minutes</span>
                <span>{formatMinutes(planUsage.usedMinutes)} / {formatMinutes(planUsage.includedMinutes)}</span>
              </div>
              <Progress value={(planUsage.usedMinutes / planUsage.includedMinutes) * 100} />
            </div>
            <div>
              <div className="mb-2 flex justify-between text-sm">
                <span>Storage</span>
                <span>{planUsage.storageUsedGb}GB / {planUsage.storageLimitGb}GB</span>
              </div>
              <Progress value={(planUsage.storageUsedGb / planUsage.storageLimitGb) * 100} />
            </div>
            <div className="grid grid-cols-3 gap-3 text-sm">
              <div className="rounded-md bg-secondary p-3"><Clock className="mb-2 h-4 w-4 text-primary" /> Queue 2</div>
              <div className="rounded-md bg-secondary p-3"><Scissors className="mb-2 h-4 w-4 text-primary" /> Clips 128</div>
              <div className="rounded-md bg-secondary p-3"><Database className="mb-2 h-4 w-4 text-primary" /> 42GB</div>
            </div>
          </CardContent>
        </Card>
      </section>

      <section className="grid gap-6 xl:grid-cols-[0.9fr_1.1fr]">
        <Card>
          <CardHeader>
            <CardTitle>Recent clips</CardTitle>
          </CardHeader>
          <CardContent className="grid gap-3">
            {clips.map((clip) => (
              <div key={clip.id} className="flex items-center justify-between rounded-md border bg-background/35 p-3">
                <div>
                  <p className="font-medium">{clip.title}</p>
                  <p className="text-sm text-muted-foreground">{clip.platform} • {clip.end_time - clip.start_time}s</p>
                </div>
                <Badge variant="accent">{clip.viral_score}</Badge>
              </div>
            ))}
          </CardContent>
        </Card>
        <Card>
          <CardHeader>
            <CardTitle>Activity feed</CardTitle>
          </CardHeader>
          <CardContent className="grid gap-3">
            {["Imported YouTube URL", "Transcription completed", "6 clips rendered", "Presigned export URLs generated"].map((item) => (
              <div key={item} className="flex items-center gap-3 rounded-md bg-secondary/60 p-3 text-sm">
                <Activity className="h-4 w-4 text-primary" />
                {item}
              </div>
            ))}
          </CardContent>
        </Card>
      </section>
    </main>
  );
}
