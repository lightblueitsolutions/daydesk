"use server";

import * as Sentry from "@sentry/nextjs";
import { newLink, sendInvitation } from "@/modules/people/invitation";
import { change } from "@/modules/settings/server";
import { fingerprint, later } from "@/modules/sign-in/server";
import { importPage, mostRows, type ImportRow, type Kind, type Preview, type Problem } from "./kinds";

const refusals = {
  too_many_rows: { problem: `${mostRows} rows is the most at a time. Split the file.` },
  too_many_tries: { problem: "Too many files at once. Try again in 10 minutes." },
};
/** As long as the database allows these two. */
const seconds = 60;

/** Tries every row and keeps none. What it answers is what importing would do now. */
export async function previewRows(
  kind: Kind,
  rows: ImportRow[],
): Promise<{ ok: true; preview: Preview } | { ok: false; problem: string }> {
  const id = crypto.randomUUID();
  const tried = await change<Omit<Preview, "id">>(
    importPage,
    "import_preview",
    { id, kind, rows },
    refusals,
    "Couldn't check this file. Try again.",
    seconds,
  );
  return tried.ok
    ? { ok: true, preview: { id, ...tried.answer } }
    : { ok: false, problem: tried.problem ?? "Couldn't check this file. Try again." };
}

type Imported = {
  good: number;
  problems: Problem[];
  company: string;
  /** `at` is the place of its row, from 1. */
  invite: { at: number; email: string; first_name: string }[];
};

/** Imports the good rows of a preview, and invites the new users. It answers which rows were skipped, and why. */
export async function importRows({
  id,
  found,
  kind,
}: Pick<Preview, "id" | "found"> & { kind: Kind }): Promise<
  { ok: true; good: number; problems: Problem[] } | { ok: false; problem: string }
> {
  const links = kind === "users" ? Array.from({ length: Math.min(found, mostRows) }, newLink) : [];
  const saved = await change<Imported>(
    importPage,
    "import_commit",
    { id, link_hashes: links.map(fingerprint) },
    {
      not_found: { problem: "This preview has ended. Upload the file again." },
      already_added: { problem: "These rows are imported already." },
    },
    "Couldn't import the rows. Try again.",
    seconds,
  );
  if (!saved.ok) return { ok: false, problem: saved.problem ?? "Couldn't import the rows. Try again." };
  const { good, problems, invite, company } = saved.answer;
  if (invite.length)
    later(async () => {
      // Five at a time. One that fails is in the delivery log, and User Master can send it again.
      for (let first = 0; first < invite.length; first += 5)
        await Promise.all(
          invite
            .slice(first, first + 5)
            .map(({ at, ...to }) =>
              sendInvitation({ ...to, company }, links[at - 1]!).catch((error) => void Sentry.captureException(error)),
            ),
        );
    });
  return { ok: true, good, problems };
}
