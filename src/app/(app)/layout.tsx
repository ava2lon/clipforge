import { AppHeader } from "@/components/app/app-header";
import { AppSidebar } from "@/components/app/app-sidebar";

export default function AppLayout({ children }: { children: React.ReactNode }) {
  return (
    <div className="min-h-screen lg:grid lg:grid-cols-[18rem_1fr]">
      <AppSidebar />
      <div className="min-w-0">
        <AppHeader title="ClipForge AI" />
        {children}
      </div>
    </div>
  );
}
