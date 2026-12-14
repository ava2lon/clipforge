import Link from "next/link";
import { Logo } from "@/components/brand/logo";
import { UpdatePasswordForm } from "@/features/auth/update-password-form";

export const metadata = {
  title: "Set a new password",
  description: "Set a new ClipForge password from your secure email reset link.",
};

export default function UpdatePasswordPage() {
  return (
    <main className="flex min-h-screen items-center justify-center px-4 py-12">
      <div className="w-full max-w-md">
        <div className="mb-8">
          <Link href="/" aria-label="ClipForge home"><Logo /></Link>
        </div>
        <h1 className="text-2xl font-bold tracking-tight text-neutral-50">Set a new password</h1>
        <p className="mb-6 mt-2 text-sm leading-relaxed text-neutral-400">
          Choose a new password for your ClipForge account. This link came from your password-reset email.
        </p>
        <UpdatePasswordForm />
        <p className="mt-6 text-center text-sm text-muted-foreground">
          <Link className="text-emerald-300 hover:underline" href="/login">Back to login</Link>
        </p>
      </div>
    </main>
  );
}
