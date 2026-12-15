"use client";

import Link from "next/link";
import { useState, useTransition } from "react";
import { AlertCircle, CheckCircle2, Eye, EyeOff, Github, Loader2, ShieldCheck, Sparkles } from "lucide-react";
import { createBrowserClient } from "@supabase/ssr";
import { Logo } from "@/components/brand/logo";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Separator } from "@/components/ui/separator";
import { motion } from "framer-motion";
import { EASE_EMPHASIS, MOTION_DURATIONS } from "@/lib/motion";
import { signupAction, loginAction, resetPasswordAction } from "./actions";

type AuthCardProps = {
  mode: "login" | "register" | "forgot";
};

const MODE_COPY = {
  login: {
    title: "Welcome back",
    subtitle: "Sign in to your ClipForge workspace to continue editing, rendering, and publishing.",
    submit: "Log in",
    pending: "Signing in…",
  },
  register: {
    title: "Create your workspace",
    subtitle: "Start turning long-form video into publish-ready clips. You can rename your workspace anytime.",
    submit: "Start free",
    pending: "Creating account…",
  },
  forgot: {
    title: "Reset your password",
    subtitle: "Enter the email you signed up with and we will send you a secure reset link.",
    submit: "Send reset link",
    pending: "Sending…",
  },
} as const;

export function AuthCard({ mode }: AuthCardProps) {
  const [isPending, startTransition] = useTransition();
  const [errorMessage, setErrorMessage] = useState<string | null>(null);
  const [successMessage, setSuccessMessage] = useState<string | null>(null);
  const [showPassword, setShowPassword] = useState(false);
  const [showConfirm, setShowConfirm] = useState(false);

  const isForgot = mode === "forgot";
  const copy = MODE_COPY[mode];

  const supabase = createBrowserClient(
    process.env.NEXT_PUBLIC_SUPABASE_URL!,
    process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY!
  );

  const handleOAuth = async (provider: "google" | "github") => {
    setErrorMessage(null);
    try {
      const { error } = await supabase.auth.signInWithOAuth({
        provider,
        options: {
          redirectTo: `https://clipforge-seven-tau.vercel.app/api/auth/callback/${provider}`,
        },
      });
      if (error) throw error;
    } catch (err: any) {
      setErrorMessage(err.message || "An error occurred initiating social authentication.");
    }
  };

  const handleSubmit = async (formData: FormData) => {
    setErrorMessage(null);
    setSuccessMessage(null);

    const email = String(formData.get("email") ?? "").trim();
    const password = String(formData.get("password") ?? "");
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
      setErrorMessage("Enter a valid email address.");
      return;
    }
    if (!isForgot) {
      if (password.length < 6) {
        setErrorMessage("Password must be at least 6 characters.");
        return;
      }
      if (mode === "register") {
        const teamName = String(formData.get("teamName") ?? "").trim();
        if (!teamName) {
          setErrorMessage("Enter a team or workspace name.");
          return;
        }
        if (password !== String(formData.get("confirmPassword") ?? "")) {
          setErrorMessage("Passwords do not match.");
          return;
        }
      }
    }

    startTransition(async () => {
      let result;
      if (mode === "register") {
        result = await signupAction(formData);
      } else if (mode === "login") {
        result = await loginAction(formData);
      } else {
        result = await resetPasswordAction(formData);
      }

      if (result && !result.success) {
        setErrorMessage(result.error || "Authentication failed. Please try again.");
      } else if (result && result.success) {
        const displayMessage = result && "message" in result ? result.message : "Action processed successfully.";
        setSuccessMessage(displayMessage);
      }
    });
  };

  return (
    <motion.main
      initial={{ opacity: 0, y: 10 }}
      animate={{ opacity: 1, y: 0 }}
      transition={{ duration: MOTION_DURATIONS.slow, ease: EASE_EMPHASIS }}
      className="grid min-h-screen lg:grid-cols-2"
    >
      <aside className="relative hidden overflow-hidden border-r border-neutral-900 lg:flex lg:flex-col lg:justify-between lg:p-10" aria-hidden="true">
        <div className="absolute inset-0 bg-[radial-gradient(ellipse_70%_55%_at_30%_10%,rgba(16,185,129,0.16),transparent_65%)]" />
        <div className="absolute inset-0 bg-[linear-gradient(to_right,#171717_1px,transparent_1px),linear-gradient(to_bottom,#171717_1px,transparent_1px)] bg-[size:3.5rem_3.5rem] opacity-15 [mask-image:radial-gradient(ellipse_70%_60%_at_50%_30%,#000_55%,transparent_100%)]" />
        <div className="relative">
          <Logo />
          <h2 className="mt-14 max-w-md text-balance text-4xl font-black leading-[1.12] tracking-tight text-neutral-50">
            Long-form in. Short-form out.
          </h2>
          <p className="mt-4 max-w-md text-sm leading-relaxed text-neutral-400">
            Transcribe, discover the moments worth posting, edit with your Brand Kit, and render platform-ready clips — with approval before anything publishes.
          </p>
        </div>
        <div className="relative space-y-3">
          {[
            ["WhisperX + PySceneDetect analysis", "Timestamped speech, speakers, and scenes for every source."],
            ["Explainable clip ranking", "Hook, context, narrative, and ending signals you can inspect."],
            ["Approval-controlled automation", "Workflows prepare content; you approve what renders and publishes."],
          ].map(([title, body]) => (
            <div key={title} className="flex gap-3 rounded-xl border border-neutral-800 bg-neutral-950/60 px-4 py-3">
              <Sparkles className="mt-0.5 h-4 w-4 shrink-0 text-emerald-400" />
              <span>
                <span className="block text-[13px] font-semibold text-neutral-100">{title}</span>
                <span className="mt-0.5 block text-xs leading-relaxed text-neutral-500">{body}</span>
              </span>
            </div>
          ))}
          <p className="flex items-center gap-1.5 pt-2 text-[11px] text-neutral-600">
            <ShieldCheck className="h-3.5 w-3.5 text-emerald-500" /> Secured by Supabase Auth · Workspace isolation with row-level security
          </p>
        </div>
      </aside>

      <section className="flex items-center justify-center px-4 py-10 sm:px-8">
        <div className="w-full max-w-md">
          <div className="mb-8 lg:hidden">
            <Link href="/" aria-label="ClipForge home"><Logo /></Link>
          </div>
          <h1 className="text-2xl font-bold tracking-tight text-neutral-50">{copy.title}</h1>
          <p className="mt-2 text-sm leading-relaxed text-neutral-400">{copy.subtitle}</p>

          {errorMessage && (
            <div role="alert" className="mt-5 flex items-start gap-2 rounded-lg border border-red-500/30 bg-red-500/10 px-3.5 py-3 text-sm font-medium text-red-300">
              <AlertCircle className="mt-0.5 h-4 w-4 shrink-0" aria-hidden="true" />{errorMessage}
            </div>
          )}
          {successMessage && (
            <div role="status" className="mt-5 flex items-start gap-2 rounded-lg border border-emerald-500/30 bg-emerald-500/10 px-3.5 py-3 text-sm font-medium text-emerald-300">
              <CheckCircle2 className="mt-0.5 h-4 w-4 shrink-0" aria-hidden="true" />{successMessage}
            </div>
          )}

          <form action={handleSubmit} className="mt-6 grid gap-4" noValidate={false}>
            {mode === "register" ? (
              <div className="grid gap-2">
                <Label htmlFor="team">Team name</Label>
                <Input id="team" name="teamName" placeholder="Northstar Studio" autoComplete="organization" required />
              </div>
            ) : null}
            <div className="grid gap-2">
              <Label htmlFor="email">Email</Label>
              <Input id="email" name="email" type="email" placeholder="creator@studio.com" autoComplete="email" required />
            </div>
            {!isForgot ? (
              <>
                <div className="grid gap-2">
                  <div className="flex items-center justify-between">
                    <Label htmlFor="password">Password</Label>
                    {mode === "login" && (
                      <Link href="/forgot-password" className="text-xs text-emerald-300 hover:underline">Forgot password?</Link>
                    )}
                  </div>
                  <div className="relative">
                    <Input
                      id="password" name="password" type={showPassword ? "text" : "password"} placeholder="••••••••"
                      autoComplete={mode === "register" ? "new-password" : "current-password"} minLength={6} required
                      className="pr-10"
                    />
                    <button
                      type="button" onClick={() => setShowPassword((v) => !v)}
                      aria-label={showPassword ? "Hide password" : "Show password"} aria-pressed={showPassword}
                      className="absolute right-1.5 top-1/2 flex h-7 w-7 -translate-y-1/2 items-center justify-center rounded-md text-neutral-400 transition-colors hover:text-neutral-100 focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-emerald-400"
                    >
                      {showPassword ? <EyeOff className="h-4 w-4" aria-hidden="true" /> : <Eye className="h-4 w-4" aria-hidden="true" />}
                    </button>
                  </div>
                  {mode === "register" && <p className="text-[11px] text-neutral-500">At least 6 characters.</p>}
                </div>
                {mode === "register" && (
                  <div className="grid gap-2">
                    <Label htmlFor="confirmPassword">Confirm password</Label>
                    <div className="relative">
                      <Input
                        id="confirmPassword" name="confirmPassword" type={showConfirm ? "text" : "password"} placeholder="••••••••"
                        autoComplete="new-password" minLength={6} required className="pr-10"
                      />
                      <button
                        type="button" onClick={() => setShowConfirm((v) => !v)}
                        aria-label={showConfirm ? "Hide confirm password" : "Show confirm password"} aria-pressed={showConfirm}
                        className="absolute right-1.5 top-1/2 flex h-7 w-7 -translate-y-1/2 items-center justify-center rounded-md text-neutral-400 transition-colors hover:text-neutral-100 focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-emerald-400"
                      >
                        {showConfirm ? <EyeOff className="h-4 w-4" aria-hidden="true" /> : <Eye className="h-4 w-4" aria-hidden="true" />}
                      </button>
                    </div>
                  </div>
                )}
              </>
            ) : null}
            <Button
              type="submit" disabled={isPending} aria-busy={isPending}
              className="mt-1 h-11 bg-emerald-500 font-semibold text-neutral-950 hover:bg-emerald-400"
            >
              {isPending ? (<><Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" />{copy.pending}</>) : copy.submit}
            </Button>
          </form>

          {!isForgot ? (
            <>
              <div className="my-5 flex items-center gap-3">
                <Separator className="flex-1" />
                <span className="text-xs text-muted-foreground">or</span>
                <Separator className="flex-1" />
              </div>
              <div className="grid gap-2">
                <Button variant="outline" type="button" onClick={() => handleOAuth("google")} disabled={isPending} className="h-11">
                  <span className="mr-2 font-semibold" aria-hidden="true">G</span> Continue with Google
                </Button>
                <Button variant="outline" type="button" onClick={() => handleOAuth("github")} disabled={isPending} className="h-11">
                  <Github className="mr-2 h-4 w-4" aria-hidden="true" /> Continue with GitHub
                </Button>
              </div>
            </>
          ) : null}

          <div className="mt-6 text-center text-sm text-muted-foreground">
            {mode === "login" ? (
              <>
                No account? <Link className="text-emerald-300 hover:underline" href="/register">Register</Link>
              </>
            ) : mode === "register" ? (
              <>
                Already have an account? <Link className="text-emerald-300 hover:underline" href="/login">Sign in</Link>
              </>
            ) : (
              <Link className="text-emerald-300 hover:underline" href="/login">Back to login</Link>
            )}
          </div>
          <p className="mt-6 text-center text-[11px] leading-relaxed text-neutral-600">
            Protected by Supabase Auth. Your workspace data stays private to your account.
          </p>
        </div>
      </section>
    </motion.main>
  );
}
