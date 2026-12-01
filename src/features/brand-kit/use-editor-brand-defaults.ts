"use client";

import { useEffect, useMemo, useState } from "react";
import { createBrowserClient } from "@supabase/ssr";

export type EditorBrandDefaults = {
  captionStyle: "karaoke" | "bold" | "minimal";
  captionPosition: "top" | "center" | "bottom";
};

export function useEditorBrandDefaults() {
  const supabase = useMemo(
    () => createBrowserClient(
      process.env.NEXT_PUBLIC_SUPABASE_URL!,
      process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY!,
    ),
    [],
  );
  const [defaults, setDefaults] = useState<EditorBrandDefaults | null>(null);
  const [loaded, setLoaded] = useState(false);

  useEffect(() => {
    let active = true;
    async function load() {
      try {
        const { data: { user }, error } = await supabase.auth.getUser();
        if (error || !user || !active) return;
        const saved = user.user_metadata?.clipforge_brand_kit;
        if (!saved || typeof saved !== "object") return;

        const value = saved as Record<string, unknown>;
        const captionStyle = value.captionStyle;
        const captionPosition = value.captionPosition;
        setDefaults({
          captionStyle: captionStyle === "Bold" || captionStyle === "Minimal"
            ? captionStyle.toLowerCase() as EditorBrandDefaults["captionStyle"]
            : "karaoke",
          captionPosition: captionPosition === "Top" || captionPosition === "Center"
            ? captionPosition.toLowerCase() as EditorBrandDefaults["captionPosition"]
            : "bottom",
        });
      } catch {
        // Brand defaults are optional; the editor retains its built-in defaults on lookup failure.
      } finally {
        if (active) setLoaded(true);
      }
    }
    void load();
    return () => { active = false; };
  }, [supabase]);

  return { defaults, loaded };
}
