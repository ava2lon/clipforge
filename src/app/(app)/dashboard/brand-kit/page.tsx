import { BrandKitEditor } from "@/features/brand-kit/brand-kit-editor";
import { BrandProfilesPanel } from "@/features/workspaces/brand-profiles-panel";

export default function BrandKitPage() {
  return (
    <div className="space-y-6">
      <header className="space-y-1 px-1">
        <h1 className="text-xl font-black uppercase font-mono tracking-tight text-neutral-100">
          Brand Kit
        </h1>
        <p className="text-xs font-medium text-neutral-400">
          Define reusable brand identity and caption defaults for your ClipForge exports.
        </p>
      </header>
      <BrandKitEditor />
      <BrandProfilesPanel />
    </div>
  );
}
