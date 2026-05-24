"use client";

import { useState } from "react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { ThemeProvider } from "next-themes";

interface ProvidersProps {
  children: React.ReactNode;
}

export function Providers({ children }: ProvidersProps) {
  // Configures a highly resilient cache manager instance safely isolated within state
  const [queryClientInstance] = useState(
    () =>
      new QueryClient({
        defaultOptions: {
          queries: {
            staleTime: 60 * 1000,             // 1-minute global telemetry cache baseline
            gcTime: 5 * 60 * 1000,            // Automatically prune dead records from RAM after 5 minutes
            refetchOnWindowFocus: false,      // Stop aggressive re-fetching when users change browser tabs
            retry: 1,                         // Restrict retry attempts on broken streaming endpoints
            refetchOnReconnect: "always",     // Automatically re-establish sync maps if worker nodes drop connection
          },
          mutations: {
            retry: 0,                         // Never auto-retry heavy data actions (like triggering video clipping jobs)
          }
        },
      })
  );

  return (
    <ThemeProvider 
      // Changed to 'data-theme' to support Tailwind v4 engine configurations cleanly
      attribute="data-theme" 
      defaultTheme="dark" 
      enableSystem={false}
      disableTransitionOnChange // Blocks flash animations from occurring during dark theme initializations
    >
      <QueryClientProvider client={queryClientInstance}>
        {children}
      </QueryClientProvider>
    </ThemeProvider>
  );
}
