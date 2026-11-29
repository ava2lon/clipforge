"use client";

import Link from "next/link";
import { useState, useTransition } from "react";
import { Github } from "lucide-react";
import { createBrowserClient } from "@supabase/ssr";
import { Logo } from "@/components/brand/logo";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Separator } from "@/components/ui/separator";

// Use inline or centralized toast alerts for validation state notifications
import { signupAction, loginAction, resetPasswordAction } from "./actions";

type AuthCardProps = {
  mode: "login" | "register" | "forgot";
};

export function AuthCard({ mode }: AuthCardProps) {
  const [isPending, startTransition] = useTransition();
  const [errorMessage, setErrorMessage] = useState<string | null>(null);
  const [successMessage, setSuccessMessage] = useState<string | null>(null);

  const isForgot = mode === "forgot";
  const title = mode === "login" ? "Welcome back" : mode === "register" ? "Create your workspace" : "Reset password";

  // Initialize the browser client for executing high-level client redirections (OAuth)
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
          // Points explicitly to your dynamic callback path handler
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
        setErrorMessage(result.error || "Authentication lifecycle execution failed.");
      } else if (result && result.success) {
        // Safe type-guard resolution to satisfy strict compiler checks
        const fallbackMsg = "Action processed successfully.";
        const displayMessage = result && "message" in result ? result.message : fallbackMsg;
        setSuccessMessage(displayMessage);
      }
    });
  };

  return (
    <main className="flex min-h-screen items-center justify-center px-4 py-12">
      <Card className="w-full max-w-md">
        <CardHeader>
          <Logo />
          <CardTitle className="mt-6 text-2xl">{title}</CardTitle>
        </CardHeader>
        <CardContent>
          {/* Status Display Messages */}
          {errorMessage && (
            <div role="alert" className="mb-4 rounded bg-destructive/10 p-3 text-sm font-medium text-destructive">
              {errorMessage}
            </div>
          )}
          {successMessage && (
            <div className="mb-4 rounded bg-emerald-500/10 p-3 text-sm font-medium text-emerald-500">
              {successMessage}
            </div>
          )}

          {/* Form Processing Area */}
          <form action={handleSubmit} className="grid gap-4">
            {mode === "register" ? (
              <div className="grid gap-2">
                <Label htmlFor="team">Team name</Label>
                <Input id="team" name="teamName" placeholder="Northstar Studio" required />
              </div>
            ) : null}
            <div className="grid gap-2">
              <Label htmlFor="email">Email</Label>
              <Input id="email" name="email" type="email" placeholder="creator@studio.com" required />
            </div>
            {!isForgot ? (
              <div className="grid gap-2">
                <Label htmlFor="password">Password</Label>
                <Input id="password" name="password" type="password" placeholder="••••••••" required />
              </div>
            ) : null}
            <Button type="submit" disabled={isPending}>
              {isPending 
                ? "Processing..." 
                : mode === "login" ? "Log in" : mode === "register" ? "Start free" : "Send reset link"}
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
                <Button variant="outline" type="button" onClick={() => handleOAuth("google")} disabled={isPending}>
                  <span className="font-semibold mr-2">G</span> Continue with Google
                </Button>
                <Button variant="outline" type="button" onClick={() => handleOAuth("github")} disabled={isPending}>
                  <Github className="mr-2 h-4 w-4" /> Continue with GitHub
                </Button>
              </div>
            </>
          ) : null}

          <div className="mt-6 text-center text-sm text-muted-foreground">
            {mode === "login" ? (
              <>
                No account? <Link className="text-primary hover:underline" href="/register">Register</Link>
                <span className="mx-2">•</span>
                <Link className="text-primary hover:underline" href="/forgot-password">Forgot password</Link>
              </>
            ) : (
              <Link className="text-primary hover:underline" href="/login">Back to login</Link>
            )}
          </div>
        </CardContent>
      </Card>
    </main>
  );
}
