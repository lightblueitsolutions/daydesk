import { redirect } from "next/navigation";
import type { NextRequest } from "next/server";
import { sessionEnded } from "@/lib/database/clients";
import { viewLink } from "@/lib/file-store/store";
import { getMe } from "@/modules/me/data";
import { idOf } from "@/modules/overview/overview";
import { openMade } from "@/modules/reports/data";
import { fileGone, fileWaits, reportsPage } from "@/modules/reports/reports";
import { failed, wayBack } from "@/modules/sign-in/server";

/** Opens a report or an export of screenshots that was made in the background, for the person who asked for it or whom a schedule sends it to, by a link that lasts 5 minutes. */
export async function GET(_: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const id = idOf((await params).id);
  let link: string | undefined;
  let why = fileGone;
  let ofScreens = false;
  try {
    const made = id ? await openMade(id) : null;
    if (made?.path) link = viewLink(made.path, `${made.report}-${made.made_on}.${made.format}`);
    ofScreens = made?.path === null;
  } catch (error) {
    if (sessionEnded(error)) redirect(await wayBack(`/rep-file-${id}`));
    failed(error, "");
    why = fileWaits;
  }
  if (link) redirect(link);
  if (ofScreens) redirect("/shared/export");
  // A schedule can send a report to someone who has no reports of their own.
  if (!(await getMe()).rights.includes("reports.view")) redirect(`/shared/${why === fileWaits ? "later" : "ended"}`);
  redirect(`${reportsPage}?${why}`);
}
