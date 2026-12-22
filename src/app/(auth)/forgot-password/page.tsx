import type { Metadata } from "next";
import { connection } from "next/server";
import { serverKey } from "@/lib/database/keys";
import { NotOnPreviews } from "@/modules/sign-in/card";
import { ForgotPasswordForm } from "@/modules/sign-in/forms";

export const metadata: Metadata = { title: "Forgot password" };
export const instant = false;

export default async function ForgotPasswordPage() {
  await connection();
  return serverKey() ? <ForgotPasswordForm /> : <NotOnPreviews title="Forgot password" what="Codes" />;
}
