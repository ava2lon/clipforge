import Link from "next/link";
import { Card, CardContent, CardHeader, CardTitle, CardDescription, CardFooter } from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { BookOpen, Clock, ArrowUpRight, Newspaper } from "lucide-react";

interface BlogPost {
  slug: string;
  title: string;
  description: string;
  category: "automation" | "playbook" | "engineering";
  readTime: string;
  date: string;
}

const mockPosts: BlogPost[] = [
  {
    slug: "multi-agent-video-orchestration-n8n",
    title: "Orchestrating Multi-Agent AI Video Pipelines with n8n and FastAPI",
    description: "Architecting a production-ready, event-driven short-form video generation system using stateless compute nodes and custom LLM evaluation agents.",
    category: "automation",
    readTime: "8 min read",
    date: "May 20, 2026"
  },
  {
    slug: "scaling-ffmpeg-stateless-compute-clusters",
    title: "Scaling Stateless FFmpeg Workers in Ephemeral Environments",
    description: "How we configured Redis task queues and resource isolation frameworks to render hundreds of localized 9:16 vertical video streams concurrently.",
    category: "engineering",
    readTime: "12 min read",
    date: "May 14, 2026"
  },
  {
    slug: "viral-hooks-algorithmic-retention-playbook",
    title: "The Algorithmic Hook Playbook: Engineering High-Retention Short-Form Clips",
    description: "A data-driven breakdown of transcription timing matrices, semantic subtitle layouts, and pacing frameworks that maximize viewer duration variables.",
    category: "playbook",
    readTime: "6 min read",
    date: "May 02, 2026"
  }
];

const categoryColorMap = {
  automation: "bg-emerald-500/10 text-emerald-400 border-emerald-500/20",
  engineering: "bg-cyan-500/10 text-cyan-400 border-cyan-500/20",
  playbook: "bg-purple-500/10 text-purple-400 border-purple-500/20"
};

export const metadata = {
  title: "Engineering Playbooks & Insights | ClipForge Blog",
  description: "Production strategies, systemic automation workflows, and architectural guides for automated AI video pipelines.",
};

export default function BlogPage() {
  return (
    <div className="min-h-screen bg-neutral-950 text-neutral-200 antialiased selection:bg-emerald-500/20 selection:text-emerald-400">
      <main className="mx-auto max-w-5xl px-4 py-20 sm:px-6 lg:px-8 space-y-12">
        
        <div className="flex flex-col gap-3 max-w-3xl border-b border-neutral-900 pb-10">
          <div className="flex items-center gap-2 text-emerald-400 font-mono text-xs font-bold uppercase tracking-widest">
            <Newspaper className="h-4 w-4" />
            <span>Operational Logbook</span>
          </div>
          <h1 className="text-3xl sm:text-4xl font-black uppercase font-mono tracking-tight text-neutral-100">
            The ClipForge Blog
          </h1>
          <p className="text-sm sm:text-base font-medium text-neutral-400 leading-relaxed">
            Automated playbooks, architectural post-mortems, and deployment matrices engineered for creators, media networks, and distributed AI video pipeline frameworks.
          </p>
        </div>

        <div className="grid gap-6 md:grid-cols-2 lg:grid-cols-3">
          {mockPosts.map((post) => (
            <Card 
              key={post.slug} 
              className="bg-neutral-950/40 border-neutral-800 backdrop-blur-sm flex flex-col justify-between group hover:border-neutral-700 transition-all duration-300 shadow-xl"
            >
              <CardHeader className="p-5 pb-3 space-y-3">
                <div className="flex items-center justify-between text-xs font-mono">
                  <Badge variant="outline" className={`capitalize text-[10px] font-bold tracking-wider rounded px-2 py-0.5 ${categoryColorMap[post.category]}`}>
                    {post.category}
                  </Badge>
                  <span className="text-neutral-500 font-medium">{post.date}</span>
                </div>
                
                <Link href={`/blog/${post.slug}`} className="block group/title">
                  <CardTitle className="text-base font-bold font-mono uppercase tracking-tight text-neutral-200 group-hover/title:text-emerald-400 transition-colors line-clamp-2 duration-200">
                    {post.title}
                  </CardTitle>
                </Link>
                
                <CardDescription className="text-xs text-neutral-400 font-medium leading-relaxed line-clamp-3">
                  {post.description}
                </CardDescription>
              </CardHeader>

              <CardFooter className="p-5 pt-0 mt-auto flex items-center justify-between border-t border-neutral-900/60 pt-4">
                <div className="flex items-center gap-1.5 text-[11px] font-mono text-neutral-500 font-semibold">
                  <Clock className="h-3.5 w-3.5 stroke-[2]" />
                  <span>{post.readTime}</span>
                </div>
                
                <Button variant="ghost" asChild className="h-7 text-xs font-bold font-mono text-neutral-400 hover:text-white p-0 group-hover:text-emerald-400 transition-colors">
                  <Link href={`/blog/${post.slug}`} className="flex items-center gap-1">
                    <span>Read Manifest</span>
                    <ArrowUpRight className="h-3.5 w-3.5 transition-transform group-hover:translate-x-0.5 group-hover:-translate-y-0.5" />
                  </Link>
                </Button>
              </CardFooter>
            </Card>
          ))}
        </div>

      </main>
    </div>
  );
}
