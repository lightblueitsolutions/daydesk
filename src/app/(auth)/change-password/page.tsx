import type { Metadata } from "next";
import { safeNext } from "@/modules/sign-in/addresses";
import { ChangePasswordForm } from "@/modules/sign-in/forms";

export const metadata: Metadata = { title: "Choose a new password" };
export const instant = false;

export default async function ChangePasswordPage({ searchParams }: PageProps<"/change-password">) {
  const { next, site } = await searchParams;
  return <ChangePasswordForm next={safeNext(String(next ?? ""))} site={String(site ?? "")} />;
}
