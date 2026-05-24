import Link from "next/link";
import { Github } from "lucide-react";
import { Logo } from "@/components/brand/logo";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Separator } from "@/components/ui/separator";

type AuthCardProps = {
  mode: "login" | "register" | "forgot";
};

export function AuthCard({ mode }: AuthCardProps) {
  const isForgot = mode === "forgot";
  const title = mode === "login" ? "Welcome back" : mode === "register" ? "Create your workspace" : "Reset password";

  return (
    <main className="flex min-h-screen items-center justify-center px-4 py-12">
      <Card className="w-full max-w-md">
        <CardHeader>
          <Logo />
          <CardTitle className="mt-6 text-2xl">{title}</CardTitle>
        </CardHeader>
        <CardContent>
          <form className="grid gap-4">
            {mode === "register" ? (
              <div className="grid gap-2">
                <Label htmlFor="team">Team name</Label>
                <Input id="team" placeholder="Northstar Studio" />
              </div>
            ) : null}
            <div className="grid gap-2">
              <Label htmlFor="email">Email</Label>
              <Input id="email" type="email" placeholder="creator@studio.com" />
            </div>
            {!isForgot ? (
              <div className="grid gap-2">
                <Label htmlFor="password">Password</Label>
                <Input id="password" type="password" placeholder="••••••••" />
              </div>
            ) : null}
            <Button type="submit">
              {mode === "login" ? "Log in" : mode === "register" ? "Start free" : "Send reset link"}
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
                <Button variant="outline">
                  <span className="font-semibold">G</span> Continue with Google
                </Button>
                <Button variant="outline">
                  <Github className="h-4 w-4" /> Continue with GitHub
                </Button>
              </div>
            </>
          ) : null}

          <div className="mt-6 text-center text-sm text-muted-foreground">
            {mode === "login" ? (
              <>
                No account? <Link className="text-primary" href="/register">Register</Link>
                <span className="mx-2">•</span>
                <Link className="text-primary" href="/forgot-password">Forgot password</Link>
              </>
            ) : (
              <Link className="text-primary" href="/login">Back to login</Link>
            )}
          </div>
        </CardContent>
      </Card>
    </main>
  );
}
