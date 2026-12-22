import type { Metadata } from "next";
import { siteHost } from "@/lib/database/visitor";
import { safeNext } from "@/modules/sign-in/addresses";
import { SignInForm } from "@/modules/sign-in/forms";

export const metadata: Metadata = { title: "Sign in" };
// The form comes with the first answer, so it works before the scripts have loaded.
export const instant = false;

const notes: Record<string, string> = {
  ended: "You've been signed out. Sign in again.",
  "password-changed": "Password changed. Sign in with the new one.",
};

export default async function SignInPage({ searchParams }: PageProps<"/sign-in">) {
  const { next, say } = await searchParams;
  const at = (await siteHost()).startsWith("work.") ? "work" : "monitor";
  return <SignInForm at={at} next={safeNext(String(next ?? ""))} note={notes[String(say)]} />;
}
