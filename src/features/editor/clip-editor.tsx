"use client";

import { useState, useEffect, useRef } from "react";
import { createBrowserClient } from "@supabase/ssr";
import { Captions, Music, Scissors, Smile, Type, Waves, Play, Pause, Save, CheckCircle } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Slider } from "@/components/ui/slider";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";

type ClipData = {
  id: string;
  project_id: string;
  start_time: number;
  end_time: number;
  viral_score: number;
  video_url: string;
  subtitle_url: string | null;
  title: string | null;
};

export function ClipEditor({ clipId }: { clipId: string }) {
  const [clip, setClip] = useState<ClipData | null>(null);
  const [loading, setLoading] = useState(true);
  const [activeTab, setActiveTab] = useState<string>("trim");
  const [isPlaying, setIsPlaying] = useState(false);
  const [currentTime, setCurrentTime] = useState(0);
  const [duration, setDuration] = useState(0);
  
  // Interactive Clip Settings States
  const [clipTitle, setClipTitle] = useState("");
  const [trimRange, setTrimRange] = useState<[number, number]>([0, 100]);
  const [subtitleStyle, setSubtitleStyle] = useState({
    fontFamily: "font-sans",
    color: "#ffffff",
    fontSize: "text-lg",
    uppercase: true
  });

  const videoRef = useRef<HTMLVideoElement>(null);

  const supabase = createBrowserClient(
    process.env.NEXT_PUBLIC_SUPABASE_URL!,
    process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY!
  );

  // Hydrate engine clip state directly from Supabase DB instance
  useEffect(() => {
    async function fetchClipData() {
      try {
        const { data, error } = await supabase
          .from("clips")
          .select("*")
          .eq("id", clipId)
          .single();

        if (error) throw error;
        if (data) {
          setClip(data);
          setClipTitle(data.title || "Untitled AI Clip");
          setTrimRange([Number(data.start_time), Number(data.end_time)]);
        }
      } catch (err) {
        console.error("Failed fetching clip meta from store:", err);
      } finally {
        setLoading(false);
      }
    }
    fetchClipData();
  }, [clipId, supabase]);

  // Sync video timeline loops with state managers
  const handleTimeUpdate = () => {
    if (!videoRef.current) return;
    const time = videoRef.current.currentTime;
    setCurrentTime(time);

    // Keep execution playback bound explicitly to selected trim paths
    if (time >= trimRange[1]) {
      videoRef.current.currentTime = trimRange[0];
    }
  };

  const handleLoadedMetadata = () => {
    if (!videoRef.current) return;
    setDuration(videoRef.current.duration);
    if (!clip) {
      setTrimRange([0, videoRef.current.duration]);
    }
  };

  const togglePlayback = () => {
    if (!videoRef.current) return;
    if (isPlaying) {
      videoRef.current.pause();
    } else {
      videoRef.current.play();
    }
    setIsPlaying(!isPlaying);
  };

  const handleTimelineScrub = (value: number[]) => {
    if (!videoRef.current || value.length === 0) return;
    videoRef.current.currentTime = value[0];
    setCurrentTime(value[0]);
  };

  const triggerExportJob = async () => {
    try {
      const gatewayUrl = process.env.NEXT_PUBLIC_API_GATEWAY_URL || "http://localhost:8000";
      const response = await fetch(`${gatewayUrl}/api/v1/export/${clipId}`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          title: clipTitle,
          start_time: trimRange[0],
          end_time: trimRange[1],
          style: subtitleStyle
        })
      });
      if (!response.ok) throw new Error("Failed initiating export engine compiler task.");
      alert("Export job submitted to background workers successfully!");
    } catch (err) {
      console.error(err);
    }
  };

  if (loading) {
    return (
      <div className="flex min-h-[60vh] items-center justify-center">
        <div className="h-8 w-8 animate-spin rounded-full border-4 border-emerald-500 border-t-transparent" />
      </div>
    );
  }

  if (!clip) {
    return (
      <div className="p-8 text-center text-muted-foreground">
        Clip metadata context record could not be resolved.
      </div>
    );
  }

  return (
    <main className="grid gap-6 p-4 sm:p-6 lg:grid-cols-[1fr_24rem] lg:p-8">
      {/* Primary Video Canvas Panel */}
      <Card className="bg-neutral-950/40 border-neutral-800 backdrop-blur-md">
        <CardHeader className="pb-3">
          <Input 
            value={clipTitle}
            onChange={(e) => setClipTitle(e.target.value)}
            className="text-xl font-bold bg-transparent border-none p-0 focus-visible:ring-0 text-neutral-100"
          />
        </CardHeader>
        <CardContent>
          {/* Interactive Player Canvas Wrapper */}
          <div className="relative mx-auto aspect-[9/16] max-h-[65vh] rounded-xl overflow-hidden border border-neutral-800 bg-neutral-950 shadow-2xl">
            <video
              ref={videoRef}
              src={clip.video_url}
              onTimeUpdate={handleTimeUpdate}
              onLoadedMetadata={handleLoadedMetadata}
              className="w-full h-full object-cover"
              onClick={togglePlayback}
              playsInline
              loop
            />
            
            {/* Real-time Rendering Subtitle Layer Preview overlay */}
            <div className="absolute bottom-16 left-0 right-0 px-4 pointer-events-none">
              <div className={`p-2 text-center drop-shadow-[0_2px_8px_rgba(0,0,0,1)] tracking-wide transition-all ${subtitleStyle.fontFamily} ${subtitleStyle.color === "#ef4444" ? "text-red-500" : subtitleStyle.color === "#eab308" ? "text-yellow-500" : "text-white"} ${subtitleStyle.fontSize} ${subtitleStyle.uppercase ? "uppercase font-black" : "font-semibold"}`}>
                {isPlaying ? "🔥 Dynamic Kinetic Subtitle Output Preview" : "Timeline Interrupted: Paused"}
              </div>
            </div>

            {/* Play/Pause Overlay Indicator Button */}
            <Button 
              onClick={togglePlayback}
              variant="secondary"
              size="icon"
              className="absolute bottom-4 right-4 rounded-full bg-neutral-900/80 text-white backdrop-blur-sm border border-neutral-800 hover:bg-neutral-800"
            >
              {isPlaying ? <Pause className="h-4 w-4" /> : <Play className="h-4 w-4 fill-white" />}
            </Button>
          </div>

          {/* Interactive Core Timeline scrubbing slider */}
          <div className="mt-6 rounded-xl border border-neutral-800 bg-neutral-900/40 p-4">
            <div className="flex items-center justify-between text-xs font-mono text-neutral-400 mb-2">
              <span>{currentTime.toFixed(2)}s</span>
              <span>{duration.toFixed(2)}s</span>
            </div>
            <Slider
              value={[currentTime]}
              min={0}
              max={duration || 100}
              step={0.05}
              onValueChange={handleTimelineScrub}
              className="mb-4"
            />
            <div className="flex items-center gap-2">
              <Waves className="h-4 w-4 text-emerald-400 shrink-0" />
              <div className="grid grid-cols-36 gap-[2px] w-full items-center h-8">
                {Array.from({ length: 36 }).map((_, idx) => (
                  <span
                    key={idx}
                    className={`rounded-sm transition-colors duration-200 ${
                      (currentTime / (duration || 1)) * 36 >= idx ? "bg-emerald-500" : "bg-neutral-800"
                    }`}
                    style={{ height: `${20 + ((idx * 13) % 18)}px` }}
                  />
                ))}
              </div>
            </div>
          </div>
        </CardContent>
      </Card>

      {/* Interactive Tool Configuration Sidebar */}
      <Card className="bg-neutral-950/40 border-neutral-800 backdrop-blur-md h-fit">
        <CardHeader>
          <CardTitle className="text-lg font-semibold tracking-tight">Editor configurations</CardTitle>
        </CardHeader>
        <CardContent className="grid gap-4">
          <Tabs value={activeTab} onValueChange={setActiveTab} className="w-full">
            <TabsList className="grid w-full grid-cols-3 bg-neutral-900 p-1">
              <TabsTrigger value="trim" className="text-xs"><Scissors className="h-3 w-3 mr-1" /> Trim</TabsTrigger>
              <TabsTrigger value="fonts" className="text-xs"><Type className="h-3 w-3 mr-1" /> Styles</TabsTrigger>
              <TabsTrigger value="audio" className="text-xs"><Music className="h-3 w-3 mr-1" /> Audio</TabsTrigger>
            </TabsList>

            <TabsContent value="trim" className="space-y-4 mt-3">
              <div className="space-y-2">
                <Label className="text-xs text-neutral-400">Clip Boundary Bounds (Seconds)</Label>
                <div className="flex items-center justify-between gap-4 font-mono text-xs">
                  <div className="bg-neutral-900 p-2 rounded border border-neutral-800 w-full text-center">In: {trimRange[0].toFixed(1)}s</div>
                  <div className="bg-neutral-900 p-2 rounded border border-neutral-800 w-full text-center">Out: {trimRange[1].toFixed(1)}s</div>
                </div>
                <div className="pt-2">
                  <Slider
                    value={[trimRange[0], trimRange[1]]}
                    min={0}
                    max={duration || 100}
                    step={0.1}
                    onValueChange={(val) => setTrimRange([val[0], val[1]])}
                  />
                </div>
              </div>
            </TabsContent>

            <TabsContent value="fonts" className="space-y-4 mt-3">
              <div className="space-y-3">
                <div>
                  <Label className="text-xs text-neutral-400">Typography Theme</Label>
                  <select 
                    value={subtitleStyle.fontFamily} 
                    onChange={(e) => setSubtitleStyle(prev => ({ ...prev, fontFamily: e.target.value }))}
                    className="w-full mt-1 bg-neutral-900 border border-neutral-800 rounded p-2 text-sm text-neutral-200"
                  >
                    <option value="font-sans">Inter Standard</option>
                    <option value="font-mono">Geist Mono Bold</option>
                    <option value="font-serif">Cinematic Serif</option>
                  </select>
                </div>

                <div>
                  <Label className="text-xs text-neutral-400">Color Palette</Label>
                  <div className="flex gap-2 mt-1">
                    {["#ffffff", "#eab308", "#ef4444"].map((color) => (
                      <button
                        key={color}
                        onClick={() => setSubtitleStyle(prev => ({ ...prev, color }))}
                        className={`w-6 h-6 rounded-full border transition-all ${subtitleStyle.color === color ? "ring-2 ring-emerald-500 scale-110" : "border-neutral-700"}`}
                        style={{ backgroundColor: color }}
                      />
                    ))}
                  </div>
                </div>
              </div>
            </TabsContent>

            <TabsContent value="audio" className="space-y-4 mt-3">
              <div className="space-y-2">
                <Label className="text-xs text-neutral-400">Background Audio Underlay</Label>
                <select className="w-full bg-neutral-900 border border-neutral-800 rounded p-2 text-sm text-neutral-400" disabled>
                  <option>None (Keep original voice mix)</option>
                  <option>Lo-Fi Beats (Viral Background Mix)</option>
                  <option>High Energy Phonk</option>
                </select>
              </div>
            </TabsContent>
          </Tabs>

          <Button 
            onClick={triggerExportJob}
            className="w-full mt-2 bg-emerald-500 hover:bg-emerald-600 text-neutral-950 font-semibold tracking-wide shadow-lg"
          >
            <CheckCircle className="h-4 w-4 mr-2" /> Render export
          </Button>
        </CardContent>
      </Card>
    </main>
  );
}
