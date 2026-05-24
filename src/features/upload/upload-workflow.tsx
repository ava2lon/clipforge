"use client";

import { useMemo } from "react";
import { Cloud, FileVideo, Link2, UploadCloud } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Progress } from "@/components/ui/progress";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { pipelineStages } from "@/lib/mock-data";
import { useUploadStore } from "@/store/upload-store";

export function UploadWorkflow() {
  const { fileName, uploadProgress, jobProgress, jobStatus, setFile, setUploadProgress, setJobProgress } =
    useUploadStore();

  const activeStage = useMemo(
    () => Math.min(pipelineStages.length - 1, Math.floor((jobProgress / 100) * pipelineStages.length)),
    [jobProgress]
  );

  return (
    <main className="grid gap-6 p-4 sm:p-6 lg:grid-cols-[1fr_24rem] lg:p-8">
      <Card>
        <CardHeader>
          <CardTitle>Upload or import long-form media</CardTitle>
        </CardHeader>
        <CardContent>
          <Tabs defaultValue="file">
            <TabsList>
              <TabsTrigger value="file"><FileVideo className="mr-2 h-4 w-4" /> File</TabsTrigger>
              <TabsTrigger value="link"><Link2 className="mr-2 h-4 w-4" /> Link</TabsTrigger>
              <TabsTrigger value="cloud"><Cloud className="mr-2 h-4 w-4" /> Cloud</TabsTrigger>
            </TabsList>
            <TabsContent value="file">
              <div className="rounded-lg border border-dashed bg-background/35 p-8 text-center">
                <UploadCloud className="mx-auto mb-4 h-10 w-10 text-primary" />
                <p className="font-medium">Drag and drop video or audio</p>
                <p className="mt-2 text-sm text-muted-foreground">MP4, MOV, MP3, WAV up to your plan limit</p>
                <Input
                  type="file"
                  className="mt-6"
                  accept="video/*,audio/*"
                  onChange={(event) => {
                    const file = event.target.files?.[0];
                    if (file) {
                      setFile(file.name);
                      setUploadProgress(64);
                      setJobProgress(24, "transcribing");
                    }
                  }}
                />
              </div>
            </TabsContent>
            <TabsContent value="link">
              <div className="grid gap-4">
                <Label htmlFor="source">YouTube, TikTok, Vimeo, Rumble, or Twitch VOD URL</Label>
                <Input id="source" placeholder="https://youtube.com/watch?v=..." />
                <Button onClick={() => setJobProgress(12, "queued")}>Create clip job</Button>
              </div>
            </TabsContent>
            <TabsContent value="cloud">
              <div className="grid gap-3 sm:grid-cols-2">
                <Button variant="outline">Import from Google Drive</Button>
                <Button variant="outline">Import from Dropbox</Button>
              </div>
            </TabsContent>
          </Tabs>
        </CardContent>
      </Card>

      <Card>
        <CardHeader>
          <CardTitle>Processing preview</CardTitle>
        </CardHeader>
        <CardContent className="grid gap-5">
          <div>
            <p className="mb-2 text-sm text-muted-foreground">{fileName ?? "No file selected"}</p>
            <Progress value={uploadProgress} />
            <p className="mt-2 text-xs text-muted-foreground">Upload {uploadProgress}%</p>
          </div>
          <div>
            <p className="mb-2 text-sm capitalize">Job: {jobStatus.replaceAll("_", " ")}</p>
            <Progress value={jobProgress} />
          </div>
          <div className="grid gap-2">
            {pipelineStages.map((stage, index) => (
              <div
                key={stage}
                className={`rounded-md border p-3 text-sm ${
                  index <= activeStage ? "bg-primary text-primary-foreground" : "bg-secondary text-muted-foreground"
                }`}
              >
                {stage}
              </div>
            ))}
          </div>
        </CardContent>
      </Card>
    </main>
  );
}
