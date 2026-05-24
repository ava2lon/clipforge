import { pipelineStages } from "@/lib/mock-data";

export default function FeaturesPage() {
  return (
    <main className="mx-auto max-w-5xl px-4 py-16 sm:px-6 lg:px-8">
      <h1 className="text-4xl font-semibold">ClipForge AI feature map</h1>
      <div className="mt-10 grid gap-3">
        {pipelineStages.map((stage, index) => (
          <div key={stage} className="glass flex items-center gap-4 rounded-lg p-4">
            <span className="font-mono text-sm text-primary">0{index + 1}</span>
            <span className="font-medium">{stage}</span>
          </div>
        ))}
      </div>
    </main>
  );
}
