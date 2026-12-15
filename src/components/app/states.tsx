import type { ReactNode } from "react";
import { AlertTriangle, type LucideIcon } from "lucide-react";
import { cn } from "@/lib/utils";

/** Shared skeleton block for Suspense fallbacks. */
export function SkeletonBlock({ className }: { className?: string }) {
  return <div aria-hidden className={cn("skeleton-shimmer rounded-md bg-secondary/70", className)} />;
}

/** Shared loading panel replacing per-page spinner hand-rolls. */
export function LoadingPanel({ label, hint }: { label: string; hint?: string }) {
  return (
    <div className="flex min-h-56 w-full flex-col items-center justify-center gap-2 rounded-xl border border-border bg-card/50 p-8 text-center" role="status">
      <SkeletonBlock className="h-3 w-40" />
      <p className="text-sm font-medium text-foreground">{label}</p>
      {hint ? <p className="max-w-sm text-xs text-muted-foreground">{hint}</p> : null}
    </div>
  );
}

interface EmptyStateProps {
  icon?: LucideIcon;
  title: string;
  description?: string;
  action?: ReactNode;
  className?: string;
}

/** Shared empty state for lists/libraries with no data yet. */
export function EmptyState({ icon: Icon, title, description, action, className }: EmptyStateProps) {
  return (
    <div className={cn("flex flex-col items-center justify-center rounded-xl border border-dashed border-border bg-card/40 p-10 text-center", className)}>
      {Icon ? <Icon className="h-8 w-8 text-muted-foreground" aria-hidden /> : null}
      <p className="mt-3 font-medium text-foreground">{title}</p>
      {description ? <p className="mt-1 max-w-md text-sm text-muted-foreground">{description}</p> : null}
      {action ? <div className="mt-4">{action}</div> : null}
    </div>
  );
}

/** Shared inline error notice (role="alert" so assistive tech announces it). */
export function ErrorNotice({ children, className }: { children: ReactNode; className?: string }) {
  return (
    <p role="alert" className={cn("flex items-start gap-2 rounded-lg border border-destructive/40 bg-destructive/10 p-3 text-sm text-destructive-foreground", className)}>
      <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0" aria-hidden />
      <span>{children}</span>
    </p>
  );
}
