"use client";

import { useMemo, useState } from "react";
import { Cloud, FileVideo, Link2, UploadCloud, Loader2 } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Progress } from "@/components/ui/progress";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { useUploadStore } from "@/store/upload-store";
import { useJobSocket } from "@/hooks/use-job-socket";

const PIPELINE_STAGES = [
  { id: "queued", label: "Ingestion" },
  { id: "transcribing", label: "Transcription" },
  { id: "detecting_highlights", label: "Highlight Detection" },
  { id: "rendering", label: "Clip Segmentation & Rendering" }
];

export function UploadWorkflow() {
  const { 
    fileName, 
    uploadProgress, 
    jobProgress, 
    jobStatus, 
    setFile, 
    setUploadProgress, 
    setJobProgress 
  } = useUploadStore();

  const [isSubmitting, setIsSubmitting] = useState(false);
  const [remoteJobId, setRemoteJobId] = useState<string | null>(null);
  const [sourceUrl, setSourceUrl] = useState("");

  // Initialize your WebSocket orchestration layer when an engine job execution id is issued
  useJobSocket(remoteJobId);

  // Compute the current visual pipeline step based on state strings from Redis
  const activeStageIndex = useMemo(() => {
    return PIPELINE_STAGES.findIndex((stage) => stage.id === jobStatus);
  }, [jobStatus]);

  // Handler 1: Chunked/Direct Multi-part File Ingestion to FastAPI Microservice Gateway
  const handleFileChange = async (event: React.ChangeEvent<HTMLInputElement>) => {
    const file = event.target.files?.[0];
    if (!file) return;

    try {
      setIsSubmitting(true);
      setFile(file.name);
      setUploadProgress(5);
      setJobProgress(0, "queued");

      const formData = new FormData();
      formData.append("file", file);

      const gatewayUrl = process.env.NEXT_PUBLIC_API_GATEWAY_URL || "http://localhost:8000";
      
      // XMLHttpRequests allow precise tracking of native upload progression
      const xhr = new XMLHttpRequest();
      
      const uploadPromise = new Promise((resolve, reject) => {
        xhr.upload.addEventListener("progress", (e) => {
          if (e.lengthComputable) {
            const percentage = Math.round((e.loaded / e.total) * 100);
            setUploadProgress(percentage);
          }
        });

        xhr.addEventListener("load", () => {
          if (xhr.status >= 200 && xhr.status < 300) {
            resolve(JSON.parse(xhr.responseText));
          } else {
            reject(new Error("Ingestion network handshaking failed."));
          }
        });

        xhr.addEventListener("error", () => reject(new Error("Network layer error.")));
      });

      xhr.open("POST", `${gatewayUrl}/api/v1/upload`);
      xhr.send(formData);

      const data = (await uploadPromise) as { job_id: string };
      
      // Bind job token to hook instance to kickstart real-time state engine hydration
      setRemoteJobId(data.job_id);
    } catch (error) {
      console.error("File upload ingestion fault:", error);
      setJobProgress(0, "failed");
    } finally {
      setIsSubmitting(false);
    }
  };

  // Handler 2: Third-party Remote URL Link Ingestion Trigger
  const handleLinkSubmission = async () => {
    if (!sourceUrl.trim()) return;

    try {
      setIsSubmitting(true);
      setFile(sourceUrl);
      setUploadProgress(100); // URL submission needs no physical block uploads
      setJobProgress(0, "queued");

      const gatewayUrl = process.env.NEXT_PUBLIC_API_GATEWAY_URL || "http://localhost:8000";
      const response = await fetch(`${gatewayUrl}/api/v1/clip`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ source_url: sourceUrl }),
      });

      if (!response.ok) throw new Error("Link target ingestion failed.");

      const data = await response.json();
      setRemoteJobId(data.job_id);
    } catch (error) {
      console.error("Link ingestion fault:", error);
      setJobProgress(0, "failed");
    } finally {
      setIsSubmitting(false);
    }
  };

  return (
    <main className="grid gap-6 p-4 sm:p-6 lg:grid-cols-[1fr_24rem] lg:p-8">
      <Card className="bg-background/40 backdrop-blur-md border-neutral-800">
        <CardHeader>
          <CardTitle className="text-xl font-semibold tracking-tight">Upload or import long-form media</CardTitle>
        </CardHeader>
        <CardContent>
          <Tabs defaultValue="file" className="w-full">
            <TabsList className="grid w-full grid-cols-3 bg-neutral-900/60 p-1">
              <TabsTrigger value="file" disabled={isSubmitting}>
                <FileVideo className="mr-2 h-4 w-4" /> File
              </TabsTrigger>
              <TabsTrigger value="link" disabled={isSubmitting}>
                <Link2 className="mr-2 h-4 w-4" /> Link
              </TabsTrigger>
              <TabsTrigger value="cloud" disabled={isSubmitting}>
                <Cloud className="mr-2 h-4 w-4" /> Cloud
              </TabsTrigger>
            </TabsList>
            
            <TabsContent value="file" className="mt-4">
              <div className="relative group rounded-lg border border-dashed border-neutral-800 bg-neutral-950/20 p-8 text-center transition-colors hover:bg-neutral-950/40">
                <UploadCloud className="mx-auto mb-4 h-10 w-10 text-emerald-400" />
                <p className="font-medium text-neutral-200">Drag and drop video or audio</p>
                <p className="mt-2 text-sm text-neutral-400">MP4, MOV, MP3, WAV up to your plan limit</p>
                <Input
                  type="file"
                  className="absolute inset-0 opacity-0 cursor-pointer"
                  accept="video/*,audio/*"
                  disabled={isSubmitting}
                  onChange={handleFileChange}
                />
              </div>
            </TabsContent>
            
            <TabsContent value="link" className="mt-4">
              <div className="grid gap-4">
                <Label htmlFor="source" className="text-neutral-300">YouTube, TikTok, Vimeo, Rumble, or Twitch VOD URL</Label>
                <Input 
                  id="source" 
                  value={sourceUrl}
                  onChange={(e) => setSourceUrl(e.target.value)}
                  placeholder="https://youtube.com/watch?v=..." 
                  className="bg-neutral-950/50 border-neutral-800 text-neutral-200"
                  disabled={isSubmitting}
                />
                <Button 
                  onClick={handleLinkSubmission} 
                  disabled={isSubmitting || !sourceUrl.trim()}
                  className="w-full bg-emerald-500 hover:bg-emerald-600 text-neutral-950 font-semibold"
                >
                  {isSubmitting ? <Loader2 className="h-4 w-4 animate-spin mr-2" /> : null}
                  Create clip job
                </Button>
              </div>
            </TabsContent>
            
            <TabsContent value="cloud" className="mt-4">
              <div className="grid gap-3 sm:grid-cols-2">
                <Button variant="outline" className="border-neutral-800 hover:bg-neutral-900" disabled>Import from Google Drive</Button>
                <Button variant="outline" className="border-neutral-800 hover:bg-neutral-900" disabled>Import from Dropbox</Button>
              </div>
            </TabsContent>
          </Tabs>
        </CardContent>
      </Card>

      <Card className="bg-background/40 backdrop-blur-md border-neutral-800 h-fit">
        <CardHeader>
          <CardTitle className="text-lg font-semibold tracking-tight">Processing preview</CardTitle>
        </CardHeader>
        <CardContent className="grid gap-6">
          <div>
            <div className="flex justify-between mb-2 text-sm">
              <span className="text-neutral-400 truncate max-w-[70%]">{fileName ?? "No file selected"}</span>
              <span className="text-neutral-500 text-xs font-mono">Upload {uploadProgress}%</span>
            </div>
            <Progress value={uploadProgress} className="h-1.5 bg-neutral-900" />
          </div>
          
          <div>
            <div className="flex justify-between mb-2 text-sm capitalize">
              <span className="text-neutral-300">Job: {jobStatus.replaceAll("_", " ")}</span>
              <span className="text-neutral-500 text-xs font-mono">{jobProgress}%</span>
            </div>
            <Progress value={jobProgress} className="h-1.5 bg-neutral-900" />
          </div>
          
          <div className="grid gap-2 pt-2 border-t border-neutral-900">
            {PIPELINE_STAGES.map((stage, index) => {
              const isCompleted = index < activeStageIndex;
              const isActive = index === activeStageIndex && jobStatus !== "failed";
              
              return (
                <div
                  key={stage.id}
                  className={`flex items-center justify-between rounded-md border p-3 text-sm transition-all duration-300 ${
                    isCompleted 
                      ? "bg-emerald-500/10 border-emerald-500/30 text-emerald-400" 
                      : isActive 
                        ? "bg-neutral-900 border-neutral-700 text-white font-medium shadow-sm animate-pulse" 
                        : "bg-neutral-950/40 border-neutral-900 text-neutral-500"
                  }`}
                >
                  <span>{stage.label}</span>
                  {isActive && <Loader2 className="h-3.5 w-3.5 animate-spin text-neutral-400" />}
                </div>
              );
            })}
          </div>
        </CardContent>
      </Card>
    </main>
  );
}
