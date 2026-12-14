"use client";

import Link from "next/link";
import { useEffect, useMemo, useState } from "react";
import { useRouter } from "next/navigation";
import { createBrowserClient } from "@supabase/ssr";
import { AlertCircle, CheckCircle2, Eye, EyeOff, Loader2 } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";

/**
 * Landing page for the existing password-reset redirect
 * (/api/auth/update-password, configured in resetPasswordAction).
 * Supabase establishes a recovery session from the email link;
 * only then may the password be changed via updateUser.
 */
export function UpdatePasswordForm() {
  const router = useRouter();
  const [checking, setChecking] = useState(true);
  const [hasSession, setHasSession] = useState(false);
  const [showPassword, setShowPassword] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [success, setSuccess] = useState(false);
  const [busy, setBusy] = useState(false);

  const supabase = useMemo(
    () => createBrowserClient(process.env.NEXT_PUBLIC_SUPABASE_URL!, process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY!),
    [],
  );

  useEffect(() => {
    let cancelled = false;
    (async () => {
      // detectSessionInUrl (default) processes recovery tokens from the hash.
      const { data } = await supabase.auth.getSession();
      if (cancelled) return;
      setHasSession(Boolean(data.session));
      setChecking(false);
    })();
    return () => { cancelled = true; };
  }, [supabase]);

  async function handleSubmit(formData: FormData) {
    setError(null);
    const password = String(formData.get("password") ?? "");
    const confirm = String(formData.get("confirmPassword") ?? "");
    if (password.length < 6) { setError("Password must be at least 6 characters."); return; }
    if (password !== confirm) { setError("Passwords do not match."); return; }
    setBusy(true);
    try {
      const { error: updateError } = await supabase.auth.updateUser({ password });
      if (updateError) throw updateError;
      setSuccess(true);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Could not update your password. Request a new reset link and try again.");
    } finally {
      setBusy(false);
    }
  }

  if (checking) {
    return <p className="flex items-center gap-2 text-sm text-neutral-400" role="status"><Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" /> Checking your reset link…</p>;
  }

  if (success) {
    return (
      <div className="space-y-4">
        <div role="status" className="flex items-start gap-2 rounded-lg border border-emerald-500/30 bg-emerald-500/10 px-3.5 py-3 text-sm font-medium text-emerald-300">
          <CheckCircle2 className="mt-0.5 h-4 w-4 shrink-0" aria-hidden="true" /> Your password has been updated.
        </div>
        <Button type="button" className="h-11 w-full bg-emerald-500 font-semibold text-neutral-950 hover:bg-emerald-400" onClick={() => { router.push("/dashboard"); router.refresh(); }}>
          Continue to dashboard
        </Button>
      </div>
    );
  }

  if (!hasSession) {
    return (
      <div className="space-y-4">
        <div role="alert" className="flex items-start gap-2 rounded-lg border border-amber-500/30 bg-amber-500/10 px-3.5 py-3 text-sm font-medium text-amber-200">
          <AlertCircle className="mt-0.5 h-4 w-4 shrink-0" aria-hidden="true" />
          This reset link is invalid or has expired. Request a new one to continue.
        </div>
        <Button asChild variant="outline" className="h-11 w-full">
          <Link href="/forgot-password">Request a new reset link</Link>
        </Button>
      </div>
    );
  }

  return (
    <form action={handleSubmit} className="grid gap-4">
      {error && (
        <div role="alert" className="flex items-start gap-2 rounded-lg border border-red-500/30 bg-red-500/10 px-3.5 py-3 text-sm font-medium text-red-300">
          <AlertCircle className="mt-0.5 h-4 w-4 shrink-0" aria-hidden="true" />{error}
        </div>
      )}
      <div className="grid gap-2">
        <Label htmlFor="password">New password</Label>
        <div className="relative">
          <Input id="password" name="password" type={showPassword ? "text" : "password"} autoComplete="new-password" minLength={6} required placeholder="••••••••" className="pr-10" />
          <button type="button" onClick={() => setShowPassword((v) => !v)} aria-label={showPassword ? "Hide password" : "Show password"} aria-pressed={showPassword} className="absolute right-1.5 top-1/2 flex h-7 w-7 -translate-y-1/2 items-center justify-center rounded-md text-neutral-400 hover:text-neutral-100 focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-emerald-400">
            {showPassword ? <EyeOff className="h-4 w-4" aria-hidden="true" /> : <Eye className="h-4 w-4" aria-hidden="true" />}
          </button>
        </div>
        <p className="text-[11px] text-neutral-500">At least 6 characters.</p>
      </div>
      <div className="grid gap-2">
        <Label htmlFor="confirmPassword">Confirm new password</Label>
        <Input id="confirmPassword" name="confirmPassword" type={showPassword ? "text" : "password"} autoComplete="new-password" minLength={6} required placeholder="••••••••" />
      </div>
      <Button type="submit" disabled={busy} aria-busy={busy} className="h-11 bg-emerald-500 font-semibold text-neutral-950 hover:bg-emerald-400">
        {busy ? (<><Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" /> Updating…</>) : "Update password"}
      </Button>
    </form>
  );
}
