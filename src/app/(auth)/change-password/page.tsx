import type { Metadata } from "next";
import { safeNext } from "@/modules/sign-in/addresses";
import { ChangePasswordForm } from "@/modules/sign-in/forms";

export const metadata: Metadata = { title: "Choose a new password" };
export const instant = false;

export default async function ChangePasswordPage({ searchParams }: PageProps<"/change-password">) {
  return <ChangePasswordForm next={safeNext(String((await searchParams).next ?? ""))} />;
}
