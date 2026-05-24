"use server";

import { createClient } from "@/lib/supabase/server";
import { redirect } from "next/navigation";

export async function signupAction(formData: FormData) {
  const email = formData.get("email") as string;
  const password = formData.get("password") as string;
  const teamName = formData.get("teamName") as string;

  const supabase = await createClient();

  const { error } = await supabase.auth.signUp({
    email,
    password,
    options: {
      data: { team_name: teamName },
      emailRedirectTo: "https://clipforge-seven-tau.vercel.app/api/auth/callback/email",
    },
  });

  if (error) return { success: false, error: error.message };
  
  return { success: true, message: "Registration successful! Check your mailbox for verification link." };
}

export async function loginAction(formData: FormData) {
  const email = formData.get("email") as string;
  const password = formData.get("password") as string;

  const supabase = await createClient();

  const { error } = await supabase.auth.signInWithPassword({
    email,
    password,
  });

  if (error) return { success: false, error: error.message };

  // Trigger server redirect cleanly after session validation
  redirect("/dashboard");
}

export async function resetPasswordAction(formData: FormData) {
  const email = formData.get("email") as string;
  const supabase = await createClient();

  const { error } = await supabase.auth.resetPasswordForEmail(email, {
    redirectTo: "https://clipforge-seven-tau.vercel.app/api/auth/update-password",
  });

  if (error) return { success: false, error: error.message };

  return { success: true, message: "Password reset link emitted. Check your inbox." };
}
