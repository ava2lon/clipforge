import { WorkspaceDashboard } from "@/features/workspaces/workspace-dashboard";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export default function WorkspacePage() {
  return <WorkspaceDashboard />;
}
