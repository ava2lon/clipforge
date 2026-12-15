import { ClientsPanel } from "@/features/workspaces/clients-panel";
import { PageHeader } from "@/components/app/page-header";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export default function WorkspaceClientsPage() {
  return (
    <div className="space-y-6">
      <PageHeader
        title="Clients"
        description="Client records in your selected workspace. External client accounts only see their own client's materials."
      />
      <ClientsPanel />
    </div>
  );
}
