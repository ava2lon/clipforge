import { AgentWorkspace } from "@/features/agent/agent-workspace";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export default function AgentPage() {
  return (
    <div className="space-y-6">
      <AgentWorkspace />
    </div>
  );
}
