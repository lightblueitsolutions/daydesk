import type { Metadata } from "next";
import { connection } from "next/server";
import { serverKey } from "@/lib/database/keys";
import { safeNext } from "@/modules/sign-in/addresses";
import { NotOnPreviews } from "@/modules/sign-in/card";
import { SignInWithCodeForm } from "@/modules/sign-in/forms";

export const metadata: Metadata = { title: "Sign in another way" };
export const instant = false;

export default async function SignInWithCodePage({ searchParams }: PageProps<"/sign-in/code">) {
  await connection();
  if (!serverKey()) return <NotOnPreviews title="Sign in another way" what="Codes" />;
  return <SignInWithCodeForm next={safeNext(String((await searchParams).next ?? ""))} />;
}
