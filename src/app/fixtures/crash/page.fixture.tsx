import { cookies } from "next/headers";

export default async function CrashPage() {
  if (!(await cookies()).has("mended")) throw new Error("A made-up failure");
  return <p>Loaded after trying again</p>;
}
