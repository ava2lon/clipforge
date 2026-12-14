import { ClientsPanel } from "@/features/workspaces/clients-panel";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export default function WorkspaceClientsPage() {
  return (
    <div className="space-y-6">
      <div className="px-1">
        <h1 className="text-xl font-black uppercase font-mono tracking-tight text-neutral-100">Clients</h1>
        <p className="text-xs font-medium text-neutral-400">
          Client records in your selected workspace. External client accounts only see their own client&apos;s materials.
        </p>
      </div>
      <ClientsPanel />
    </div>
  );
}
