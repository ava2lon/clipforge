"use client";

import { useEffect } from "react";

interface RouteErrorProps {
  error: Error & { digest?: string };
  reset: () => void;
}

export default function RouteError({ error, reset }: RouteErrorProps) {
  useEffect(() => {
    // Keep client diagnostics useful without logging user content or stack traces.
    console.error("[ClipForge] route rendering failed", {
      name: error.name,
      digest: error.digest ?? "unavailable",
    });
  }, [error]);

  return (
    <main
      className="flex min-h-[60vh] flex-col items-center justify-center gap-4 px-6 py-16 text-center"
      role="alert"
      aria-live="assertive"
    >
      <div className="max-w-md space-y-3">
        <p className="font-mono text-xs font-semibold uppercase tracking-widest text-amber-500">
          Workspace error
        </p>
        <h1 className="text-2xl font-semibold text-neutral-100">
          This page could not be loaded
        </h1>
        <p className="text-sm leading-6 text-neutral-400">
          The page encountered an unexpected error. Your saved projects and
          clips have not been changed by this message.
        </p>
      </div>
      <button
        type="button"
        onClick={reset}
        className="inline-flex h-10 items-center justify-center rounded-md bg-emerald-500 px-4 text-sm font-semibold text-neutral-950 transition-colors hover:bg-emerald-400 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-emerald-400 focus-visible:ring-offset-2 focus-visible:ring-offset-neutral-950"
      >
        Try again
      </button>
      {error.digest ? (
        <p className="font-mono text-xs text-neutral-600">
          Reference: {error.digest}
        </p>
      ) : null}
    </main>
  );
}
