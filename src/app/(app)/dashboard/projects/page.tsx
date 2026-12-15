"use client";

import { useState } from "react";
import Link from "next/link";
import { FolderKanban, Loader2, Plus, UploadCloud } from "lucide-react";
import { useProjects } from "@/features/projects/use-projects";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { PageHeader } from "@/components/app/page-header";
import { Reveal, Stagger, StaggerItem } from "@/components/motion/motion-primitives";

export default function ProjectsPage() {
  const { projects, loading, creating, error, setError, createProject } = useProjects();
  const [title, setTitle] = useState("");

  const handleCreate = async () => {
    const project = await createProject(title);
    if (project) setTitle("");
  };

  return (
    <div className="space-y-6">
      <PageHeader
        title="Projects"
        description="Organize source videos, processing jobs, and generated clips by project."
        actions={
          <Button asChild className="bg-emerald-500 text-neutral-950 hover:bg-emerald-400">
            <Link href="/dashboard/upload"><UploadCloud className="mr-2 h-4 w-4" /> Upload video</Link>
          </Button>
        }
      />

      <Card className="border-neutral-800 bg-neutral-950/50">
        <CardHeader>
          <CardTitle className="text-base text-neutral-100">Create a project</CardTitle>
          <CardDescription className="text-neutral-400">Project names can contain up to 100 characters.</CardDescription>
        </CardHeader>
        <CardContent className="flex flex-col gap-3 sm:flex-row sm:items-end">
          <div className="flex-1 space-y-2">
            <Label htmlFor="project-title">Project name</Label>
            <Input id="project-title" value={title} maxLength={100} placeholder="e.g. Product launch campaign" onChange={(event) => { setTitle(event.target.value); setError(null); }} />
          </div>
          <Button onClick={handleCreate} disabled={creating || !title.trim()} className="sm:min-w-36">
            {creating ? <Loader2 className="mr-2 h-4 w-4 animate-spin" /> : <Plus className="mr-2 h-4 w-4" />}
            {creating ? "Creating..." : "Create project"}
          </Button>
        </CardContent>
      </Card>

      {error && <p role="alert" className="rounded-lg border border-red-500/30 bg-red-500/10 p-3 text-sm text-red-300">{error}</p>}

      <section className="space-y-3">
        <div className="flex items-center justify-between">
          <h3 className="text-sm font-semibold text-neutral-200">Your projects</h3>
          <span className="text-xs font-mono text-neutral-500">{loading ? "Loading..." : `${projects.length} total`}</span>
        </div>
        {loading ? (
          <div className="flex min-h-40 items-center justify-center gap-2 text-sm text-neutral-400"><Loader2 className="h-4 w-4 animate-spin" /> Loading projects</div>
        ) : projects.length === 0 ? (
          <Reveal>
          <div className="rounded-xl border border-dashed border-neutral-800 p-10 text-center">
            <FolderKanban className="mx-auto h-8 w-8 text-neutral-500" />
            <p className="mt-3 font-medium text-neutral-200">No projects yet</p>
            <p className="mt-1 text-sm text-neutral-500">Create a project above before ingesting your first video.</p>
          </div>
          </Reveal>
        ) : (
          <Stagger className="grid gap-3 sm:grid-cols-2 xl:grid-cols-3">
            {projects.map((project) => (
              <StaggerItem key={project.id}>
              <Card className="h-full border-neutral-800 bg-neutral-950/50">
                <CardHeader className="pb-3">
                  <CardTitle className="line-clamp-2 text-base text-neutral-100">{project.title}</CardTitle>
                  <CardDescription className="text-xs text-neutral-500">
                    {project.created_at ? `Created ${new Date(project.created_at).toLocaleDateString()}` : "Project"}
                  </CardDescription>
                </CardHeader>
                <CardContent>
                  <Button asChild variant="outline" className="w-full border-border">
                    <Link href={`/dashboard/upload?projectId=${encodeURIComponent(project.id)}`}>
                      <UploadCloud className="mr-2 h-4 w-4" /> Upload into project
                    </Link>
                  </Button>
                </CardContent>
              </Card>
              </StaggerItem>
            ))}
          </Stagger>
        )}
      </section>
    </div>
  );
}
