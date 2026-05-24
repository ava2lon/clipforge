import { notFound } from "next/navigation";
import { Badge } from "@/components/ui/badge";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Progress } from "@/components/ui/progress";
import { clips, jobs, projects } from "@/lib/mock-data";

export function ProjectDetail({ projectId }: { projectId: string }) {
  const project = projects.find((item) => item.id === projectId);

  if (!project) {
    notFound();
  }

  const projectClips = clips.filter((clip) => clip.project_id === projectId);
  const job = jobs.find((item) => item.project_id === projectId);

  return (
    <main className="grid gap-6 p-4 sm:p-6 lg:p-8">
      <div className="flex flex-col gap-3 sm:flex-row sm:items-end sm:justify-between">
        <div>
          <h1 className="text-2xl font-semibold">{project.title}</h1>
          <p className="mt-2 text-muted-foreground">{project.source_url ?? "Uploaded file"} • {project.duration}s</p>
        </div>
        <Badge>{project.status}</Badge>
      </div>
      {job ? (
        <Card>
          <CardHeader>
            <CardTitle>{job.stage}</CardTitle>
          </CardHeader>
          <CardContent>
            <Progress value={job.progress} />
          </CardContent>
        </Card>
      ) : null}
      <div className="grid gap-4 md:grid-cols-3">
        {projectClips.map((clip) => (
          <Card key={clip.id}>
            <CardHeader>
              <CardTitle>{clip.title}</CardTitle>
            </CardHeader>
            <CardContent>
              <p className="text-sm text-muted-foreground">{clip.start_time}s to {clip.end_time}s</p>
              <Badge className="mt-4" variant="accent">Viral {clip.viral_score}</Badge>
            </CardContent>
          </Card>
        ))}
      </div>
    </main>
  );
}
