"use server";

import { redirect } from "next/navigation";
import { refresh } from "next/cache";
import { asPerson, asServer, run, sessionEnded } from "@/lib/database/clients";
import { deleteFile, readFile, saveFile, viewLink } from "@/lib/file-store/store";
import { change } from "@/modules/settings/server";
import { failed, later, wayBack, words } from "@/modules/sign-in/server";
import type { SaveResult } from "@/ui/form";
import { blurredCopy } from "./blur";
import { shotsPage } from "./shots";

/** Links to whole pictures, for 5 minutes. The database leaves out what the person may not open. */
export async function openShots(ids: string[]): Promise<Record<string, string>> {
  try {
    const found = await run<{ id: string; path: string }[]>(await asPerson(), "media_link", {
      kind: "screenshot",
      ids,
    });
    return Object.fromEntries(found.map(({ id, path }) => [id, viewLink(path)]));
  } catch (error) {
    if (sessionEnded(error)) redirect(await wayBack(shotsPage));
    throw error;
  }
}

type Places = { blur: string; path: string; thumb_path: string; new_path: string; new_thumb_path: string };
const problem = "Couldn't blur. Try again.";
const gone = { ok: false, problem: "Someone else has already blurred this one. Reload the page." } as const;

/** Puts a blurred copy in the place of a screenshot and deletes the original. */
export async function blurShot(id: string, typed: FormData): Promise<SaveResult> {
  const reason = words(typed, "reason");
  const started = await change<Places>(
    shotsPage,
    "screenshot_blur",
    { screenshot: id, reason },
    {
      "invalid: reason": { fields: { reason: reason ? "Say it in 3 to 300 letters." : "A reason is required." } },
      not_found: gone,
    },
  );
  if (!started.ok) return started.fields || started.problem === gone.problem ? started : { ok: false, problem };
  const { answer } = started;
  try {
    const { whole, small } = await blurredCopy(await readFile(answer.path));
    await Promise.all([
      saveFile(answer.new_path, "image/webp", Buffer.from(whole)),
      saveFile(answer.new_thumb_path, "image/webp", Buffer.from(small)),
    ]);
    const isFirst = await run<boolean>(asServer(), "screenshot_blurred", { blur: answer.blur, bytes: whole.length });
    if (!isFirst) return gone;
  } catch (error) {
    return { ok: false, problem: failed(error, problem).problem };
  }
  // The scheduler deletes them again within minutes, so nothing stays if this fails.
  later(() => Promise.all([deleteFile(answer.path), deleteFile(answer.thumb_path)]));
  refresh();
  return { ok: true };
}
