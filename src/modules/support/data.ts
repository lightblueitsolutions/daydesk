import "server-only";

import { asPerson, read } from "@/lib/database/clients";

/** When support access ends. Nothing while it is off. */
export async function getSupportAccess() {
  const [open] = await read<{ ends_at: string }[]>(
    (await asPerson())
      .from("support_access")
      .select("ends_at")
      .is("closed_at", null)
      .gt("ends_at", new Date().toISOString())
      .order("ends_at", { ascending: false })
      .limit(1),
  );
  return open?.ends_at;
}
