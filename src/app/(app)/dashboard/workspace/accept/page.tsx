import { Suspense } from "react";
import { InviteAccept } from "@/features/workspaces/invite-accept";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export default function WorkspaceAcceptPage() {
  return (
    <Suspense>
      <InviteAccept />
    </Suspense>
  );
}
