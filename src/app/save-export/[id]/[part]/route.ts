import { redirect } from "next/navigation";
import type { NextRequest } from "next/server";
import { sessionEnded } from "@/lib/database/clients";
import { viewLink } from "@/lib/file-store/store";
import { openPart } from "@/modules/export/data";
import { exportPage, partName } from "@/modules/export/export";
import { idOf } from "@/modules/overview/overview";
import { failed, wayBack } from "@/modules/sign-in/server";

/** Saves one part of an export, for a Super Admin of the company, by a link that lasts 5 minutes. */
export async function GET(_: NextRequest, { params }: { params: Promise<{ id: string; part: string }> }) {
  const asked = await params;
  const id = idOf(asked.id);
  const part = /^[1-9]\d{0,3}$/.test(asked.part) && Number(asked.part);
  let link: string | undefined;
  let why = "gone";
  try {
    const file = id && part && (await openPart(id, part));
    if (file) link = viewLink(file.path, partName(file.short_name, file.made_on, file.part));
  } catch (error) {
    if (sessionEnded(error)) redirect(await wayBack(exportPage));
    failed(error, "");
    why = "wait";
  }
  redirect(link ?? `${exportPage}?file=${why}`);
}
