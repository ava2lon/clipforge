"use client";

import { useCallback, useEffect, useMemo, useState } from "react";
import { createBrowserClient } from "@supabase/ssr";
import { createStorageTimeoutFetch } from "@/lib/supabase/storage-timeout-fetch";

export type Project = {
  id: string;
  title: string;
  created_at?: string;
};

export function useProjects() {
  const supabase = useMemo(() => createBrowserClient(
    process.env.NEXT_PUBLIC_SUPABASE_URL!,
    process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY!,
    { global: { fetch: createStorageTimeoutFetch() } },
  ), []);
  const [projects, setProjects] = useState<Project[]>([]);
  const [loading, setLoading] = useState(true);
  const [creating, setCreating] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [selectedProjectId, setSelectedProjectId] = useState("");

  const refresh = useCallback(async () => {
    setLoading(true);
    setError(null);
    const { data, error: queryError } = await supabase
      .from("projects")
      .select("id, title, created_at")
      .order("created_at", { ascending: false });
    if (queryError) {
      setError("Could not load your projects. Refresh the page and try again.");
    } else {
      const available = (data || []) as Project[];
      setProjects(available);
      setSelectedProjectId((current) =>
        available.some((project) => project.id === current)
          ? current
          : available[0]?.id || ""
      );
    }
    setLoading(false);
  }, [supabase]);

  useEffect(() => {
    void refresh();
  }, [refresh]);

  const createProject = useCallback(async (rawTitle: string) => {
    const title = rawTitle.trim();
    if (!title) {
      setError("Enter a project name.");
      return null;
    }
    if (title.length > 100) {
      setError("Project names must be 100 characters or fewer.");
      return null;
    }

    setCreating(true);
    setError(null);
    try {
      const { data: { user }, error: userError } = await supabase.auth.getUser();
      if (userError || !user) throw new Error("Your session has expired. Sign in again.");

      const { data, error: insertError } = await supabase
        .from("projects")
        .insert({ user_id: user.id, title })
        .select("id, title, created_at")
        .single();
      if (insertError) throw insertError;

      const project = data as Project;
      setProjects((current) => [project, ...current.filter((item) => item.id !== project.id)]);
      setSelectedProjectId(project.id);
      return project;
    } catch (createError) {
      setError(createError instanceof Error ? createError.message : "Could not create your project.");
      return null;
    } finally {
      setCreating(false);
    }
  }, [supabase]);

  return {
    projects,
    loading,
    creating,
    error,
    setError,
    selectedProjectId,
    setSelectedProjectId,
    createProject,
    refresh,
  };
}
