import type { Metadata } from "next";
import { getEntries } from "@/modules/audit/data";
import { onePage } from "@/modules/audit/entry";
import { AuditTrail } from "@/modules/audit/panel";
import { getMe } from "@/modules/me/data";
import { firstPage } from "@/modules/sign-in/addresses";
import { NotFound } from "@/ui/not-found";

export const metadata: Metadata = { title: "Audit Trail" };
export const instant = false;

export default async function AuditPage() {
  const me = await getMe();
  if (!me.rights.includes("audit.view")) return <NotFound home={firstPage} />;
  const newest = await getEntries("all", me.time_zone, onePage + 1);
  return <AuditTrail newest={newest} mayDownload={me.rights.includes("audit.export")} />;
}
