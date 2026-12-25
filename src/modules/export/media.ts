import "server-only";

import sharp from "sharp";
import { asServer, run } from "@/lib/database/clients";
import { openFile, readIfThere, saveLarge } from "@/lib/file-store/store";
import { contactSheet } from "@/lib/files/contact-sheet";
import { zipFile } from "@/lib/files/zip";
import { day as dayWords } from "@/lib/formats";
import { patiently } from "@/lib/patiently";
import { hourSpan } from "@/modules/screenshots/shots";
import { cutPart, type Step } from "./cut";
import { filesOf, type FileRow } from "./steps";

type Media = {
  name: string;
  day: string;
  hour: number | null;
  /** Small pictures on pages instead of the pictures themselves. */
  sheet: boolean;
  shots: (FileRow & { small: string; device: string; screen: number; time: string })[];
  clips: FileRow[];
};
export type MediaJob = { id: string; path: string; format: "zip" | "pdf"; company: string };

/** More than a zip file that every computer opens can hold. A day of one person never gets there. */
const MOST = 3_900_000_000;
const AHEAD = 16;

/** Makes the screenshots and recordings of one day into a file. Answers how many bytes it has. */
export async function makeMedia({ id, path, format, company }: MediaJob) {
  const media = await patiently(() => run<Media>(asServer(), "media_files", { job: id }, 60));
  const { name, day, hour, sheet, shots, clips } = media;
  const pages = () =>
    contactSheet({
      title: "Screenshots",
      line: [name, dayWords(day), ...(hour === null ? [] : [hourSpan(hour)])].join(" · "),
      foot: company,
      pictures: pictures(shots),
    });
  if (format === "pdf") return saveLarge(path, "application/pdf", pages());

  const missing: string[] = [];
  const files = (kind: string, rows: FileRow[]) =>
    filesOf(
      kind,
      {
        page: async (after) => (after ? [] : rows),
        small: (file) => patiently(() => readIfThere(file)),
        large: (file) => patiently(() => openFile(file)),
      },
      missing,
      Infinity,
    );
  const sheetStep: Step = {
    name: "sheet",
    async *entries() {
      yield { name: "Contact sheet.pdf", parts: pages(), packed: true, bytes: 0, after: null };
    },
  };
  const steps = [...(sheet ? (shots.length ? [sheetStep] : []) : [files("shots", shots)]), files("clips", clips)];
  const part = cutPart(steps, null, { bytes: MOST, files: 60_000, goOn: () => true }, missing);
  const bytes = await saveLarge(path, "application/zip", zipFile(part.entries));
  if (part.reached()) throw new Error("The screenshots and recordings of one day don't fit in one file");
  return bytes;
}

/** The small pictures as a PDF can hold them, a few ahead. */
async function* pictures(shots: Media["shots"]) {
  const several = new Set(shots.map(({ device, screen }) => `${device} ${screen}`)).size > 1;
  for (let next = 0; next < shots.length; next += AHEAD)
    yield* await Promise.all(
      shots.slice(next, next + AHEAD).map(async ({ small, time, device, screen }) => {
        const picture = await patiently(() => readIfThere(small));
        return {
          words: several ? `${time} · ${device} · Screen ${screen}` : `${time} · ${device}`,
          jpeg: picture && (await sharp(picture).jpeg({ quality: 80 }).toBuffer()),
        };
      }),
    );
}
