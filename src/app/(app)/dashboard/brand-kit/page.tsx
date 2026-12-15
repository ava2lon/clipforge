import { BrandKitEditor } from "@/features/brand-kit/brand-kit-editor";
import { PageHeader } from "@/components/app/page-header";
import { BrandProfilesPanel } from "@/features/workspaces/brand-profiles-panel";

export default function BrandKitPage() {
  return (
    <div className="space-y-6">
      <PageHeader
        title="Brand Kit"
        description="Define reusable brand identity and caption defaults for your ClipForge exports."
      />
      <BrandKitEditor />
      <BrandProfilesPanel />
    </div>
  );
}
