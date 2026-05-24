import { notFound } from "next/navigation";
import { Captions, Music, Scissors, Smile, Type, Waves } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { clips } from "@/lib/mock-data";

const editorTools = [
  { icon: Scissors, label: "Trim clip" },
  { icon: Captions, label: "Edit subtitles" },
  { icon: Type, label: "Change fonts" },
  { icon: Smile, label: "Emoji overlays" },
  { icon: Music, label: "Background music" }
];

export function ClipEditor({ clipId }: { clipId: string }) {
  const clip = clips.find((item) => item.id === clipId);

  if (!clip) {
    notFound();
  }

  return (
    <main className="grid gap-6 p-4 sm:p-6 lg:grid-cols-[1fr_22rem] lg:p-8">
      <Card>
        <CardHeader>
          <CardTitle>{clip.title}</CardTitle>
        </CardHeader>
        <CardContent>
          <div className="mx-auto aspect-[9/16] max-h-[70vh] rounded-md border bg-[linear-gradient(160deg,#111827,#1f2937_45%,#0f766e)] p-5">
            <div className="flex h-full flex-col justify-end">
              <div className="rounded-md bg-white p-3 text-center text-lg font-black uppercase text-black">
                This is where the edited subtitles preview
              </div>
            </div>
          </div>
          <div className="mt-6 rounded-md border bg-secondary/50 p-4">
            <Waves className="mb-3 h-5 w-5 text-primary" />
            <div className="grid grid-cols-12 gap-1">
              {Array.from({ length: 36 }).map((_, index) => (
                <span
                  key={index}
                  className="rounded-sm bg-primary/70"
                  style={{ height: `${18 + ((index * 17) % 42)}px` }}
                />
              ))}
            </div>
          </div>
        </CardContent>
      </Card>
      <Card>
        <CardHeader>
          <CardTitle>Editor tools</CardTitle>
        </CardHeader>
        <CardContent className="grid gap-3">
          {editorTools.map((tool) => (
            <Button key={tool.label} variant="outline" className="justify-start">
              <tool.icon className="h-4 w-4" /> {tool.label}
            </Button>
          ))}
          <Button className="mt-3">Render export</Button>
        </CardContent>
      </Card>
    </main>
  );
}
