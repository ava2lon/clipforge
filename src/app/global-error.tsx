"use client";

import { useEffect } from "react";
import "./globals.css";

interface GlobalErrorProps {
  error: Error & { digest?: string };
  reset: () => void;
}

export default function GlobalError({ error, reset }: GlobalErrorProps) {
  useEffect(() => {
    console.error("[ClipForge] application shell rendering failed", {
      name: error.name,
      digest: error.digest ?? "unavailable",
    });
  }, [error]);

  return (
    <html lang="en">
      <body className="min-h-screen bg-neutral-950 font-sans text-neutral-200 antialiased">
        <main
          className="flex min-h-screen flex-col items-center justify-center gap-4 px-6 py-16 text-center"
          role="alert"
          aria-live="assertive"
        >
          <div className="max-w-md space-y-3">
            <p className="font-mono text-xs font-semibold uppercase tracking-widest text-amber-500">
              Application error
            </p>
            <h1 className="text-2xl font-semibold text-neutral-100">
              ClipForge could not start this page
            </h1>
            <p className="text-sm leading-6 text-neutral-400">
              An unexpected application error occurred. Retry the page; if the
              problem continues, share the reference code with support.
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
      </body>
    </html>
  );
}
