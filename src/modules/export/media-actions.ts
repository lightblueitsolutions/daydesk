"use server";

import { viewLink } from "@/lib/file-store/store";
import { recordingsPage } from "@/modules/recordings/clips";
import { shotsPage } from "@/modules/screenshots/shots";
import { change } from "@/modules/settings/server";
import type { SaveResult } from "@/ui/form";

type Asked = { who: string; day: string; hour: number | null; recordings: boolean; format: "zip" | "pdf" };

/** Has the screenshots of an hour or a day made into a file in the background. */
export const exportShots = async (id: string, { day, ...asked }: Asked): Promise<SaveResult> =>
  change(
    shotsPage,
    "media_export",
    { id, on_day: day, ...asked },
    {
      nothing: { problem: "There is nothing to export here." },
      too_many: { problem: "Three of your exports are still being made. Try again when one is ready." },
    },
    "Couldn't start the export. Try again.",
  );

/** A link that saves one clip, for 5 minutes. */
export async function exportClip(id: string): Promise<{ ok: true; link: string } | Extract<SaveResult, { ok: false }>> {
  const found = await change<{ path: string; number: string }>(
    recordingsPage,
    "recording_export",
    { recording: id },
    {},
    "Couldn't export this recording. Try again.",
  );
  return found.ok ? { ok: true, link: viewLink(found.answer.path, `${found.answer.number}.mp4`) } : found;
}
