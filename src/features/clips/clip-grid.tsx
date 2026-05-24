import Link from "next/link";
import { Download, Edit3, Sparkles } from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { clips } from "@/lib/mock-data";

export function ClipGrid() {
  return (
    <main className="grid gap-6 p-4 sm:p-6 lg:p-8">
      <div>
        <h1 className="text-2xl font-semibold">AI Clips</h1>
        <p className="mt-2 text-muted-foreground">Ranked clips with scoring and export controls.</p>
      </div>
      <div className="grid gap-4 md:grid-cols-2 xl:grid-cols-3">
        {clips.map((clip) => (
          <Card key={clip.id}>
            <CardHeader>
              <div className="aspect-[9/16] rounded-md border bg-[linear-gradient(160deg,#172554,#111827_55%,#134e4a)] p-4">
                <div className="flex h-full flex-col justify-between">
                  <Badge className="w-fit" variant="accent">{clip.platform}</Badge>
                  <div className="rounded-md bg-white p-3 text-center text-sm font-black uppercase text-black">
                    {clip.title}
                  </div>
                </div>
              </div>
              <CardTitle>{clip.title}</CardTitle>
            </CardHeader>
            <CardContent className="grid gap-4">
              <div className="grid grid-cols-2 gap-2 text-sm">
                <div className="rounded-md bg-secondary p-3">Viral {clip.viral_score}</div>
                <div className="rounded-md bg-secondary p-3">Hook {clip.hook_score}</div>
                <div className="rounded-md bg-secondary p-3">Emotion {clip.emotion_score}</div>
                <div className="rounded-md bg-secondary p-3">Retention {clip.retention_score}</div>
              </div>
              <div className="flex gap-2">
                <Button asChild className="flex-1">
                  <Link href={`/editor/${clip.id}`}><Edit3 className="h-4 w-4" /> Edit</Link>
                </Button>
                <Button variant="outline" size="icon" aria-label="Download clip">
                  <Download className="h-4 w-4" />
                </Button>
                <Button variant="outline" size="icon" aria-label="Generate caption">
                  <Sparkles className="h-4 w-4" />
                </Button>
              </div>
            </CardContent>
          </Card>
        ))}
      </div>
    </main>
  );
}
