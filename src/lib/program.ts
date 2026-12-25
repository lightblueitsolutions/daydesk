import "server-only";

import { createHash } from "node:crypto";
import {
  cleanUpIsSetUp,
  deleteFile,
  fileSize,
  fileStoreIsSetUp,
  readIfThere,
  saveFile,
  saveLarge,
  viewLink,
} from "./file-store/store";

export type Program = { version: string; bytes: number };
type Release = Program & { sha256: string };
/** `before` is the version that came before it, whose file is still there. `older` are those that devices may still be getting. */
type Stored = Program & { before?: string; older?: string[] };

const isVersion = (typed: string) => /^\d{1,5}\.\d{1,5}\.\d{1,5}$/.test(typed);

/**
 * Where the releases of the Windows program are. GitHub's machine makes one after every change to it that passed all
 * checks (release.yml). Nothing on a copy of the site that isn't built from the repository.
 */
function releases() {
  // PROGRAM_RELEASES is only for the automatic tests, which have a stand-in.
  if (process.env.PROGRAM_RELEASES) return process.env.PROGRAM_RELEASES;
  // Written in when the site is built (next.config.ts).
  const repository = process.env.REPOSITORY;
  return repository?.includes("/") ? `https://github.com/${repository}/releases` : undefined;
}

/** Waits 15 seconds for the answer to begin. What it holds may take 4 minutes, so that the next look finds nobody at it. */
async function ask(address: string) {
  const patience = new AbortController();
  const enough = setTimeout(() => patience.abort(), 15_000);
  const answer = await fetch(address, {
    cache: "no-store",
    signal: AbortSignal.any([patience.signal, AbortSignal.timeout(240_000)]),
  }).finally(() => clearTimeout(enough));
  if (answer.ok && answer.body) return answer;
  await answer.body?.cancel();
  if (answer.status === 404) return undefined;
  throw new Error(`The program's releases answered ${answer.status}.`);
}

const newest = "programs/newest.json";
const copying = "programs/copying.txt";
const fileOf = (version: string) => `programs/${version}.exe`;

async function inStore() {
  const about = await readIfThere(newest);
  return about && (JSON.parse(about.toString()) as Stored);
}

/** The newest version that the file store has, or nothing when there is none. */
export async function newestProgram(): Promise<Program | undefined> {
  const found = fileStoreIsSetUp() ? await inStore() : undefined;
  return found && { version: found.version, bytes: found.bytes };
}

/** Saves that version straight from the store, under the name that lets a device join the company with this code. */
export const installerLink = (version: string, code: string) => viewLink(fileOf(version), `DayDeskSetup-${code}.exe`);

/** The file of this version for a device that is told to update, or nothing when the store doesn't have it. */
export async function programFile(version: string) {
  if (!isVersion(version)) throw new Error("That isn't a version.");
  const bytes = await fileSize(fileOf(version));
  return bytes ? { file: viewLink(fileOf(version)), bytes } : undefined;
}

/**
 * Copies a new release into the file store, from where browsers get it at full speed. The scheduler calls it each
 * minute. It looks for a new one every 10 minutes, or at once while the store has none. `inUse` tells which version devices are still getting as an update.
 */
export async function storeNewestProgram(inUse: () => Promise<string | null>, now = new Date()) {
  const from = releases();
  if (!from) return;
  const before = await inStore();
  if (before && now.getUTCMinutes() % 10) return;
  const about = await ask(`${from}/latest/download/program.json`);
  if (!about) return;
  const { version, bytes, sha256 } = (await about.json()) as Release;
  if (!isVersion(version) || !Number.isSafeInteger(bytes)) throw new Error("The program's release can't be read.");
  if (version === before?.version) return;
  // One that is being copied, or that failed just now, is left alone for 5 minutes.
  const begun = await readIfThere(copying);
  if (begun && now.getTime() - Date.parse(begun.toString()) < 300_000) return;
  await saveFile(copying, "text/plain", Buffer.from(now.toISOString()));
  const wanted = await inUse();

  const file = await ask(`${from}/download/windows-v${version}/DayDeskDeviceManager.exe`);
  if (!file?.body) throw new Error(`There is no file of version ${version}.`);
  const hash = createHash("sha256");
  const passing = async function* (pieces: AsyncIterable<Uint8Array>) {
    for await (const piece of pieces) {
      hash.update(piece);
      yield piece;
    }
  };
  const saved = await saveLarge(fileOf(version), "application/octet-stream", passing(file.body));
  if (saved !== bytes || hash.digest("hex") !== sha256)
    throw new Error(`The file of version ${version} isn't the one that was released.`);
  // Only now is it offered.
  // Someone may still be downloading the one before. When a release was taken back, the older one is the newest again.
  const others = [before?.before, ...(before?.older ?? [])].filter((one) => one && one !== version) as string[];
  const offer = (older: string[]) => {
    const stored: Stored = { version, bytes, before: before?.version, older };
    return saveFile(newest, "application/json", Buffer.from(JSON.stringify(stored)));
  };
  // Named until it is gone, so that one that couldn't be deleted now goes with the next version.
  await offer(others);
  if (!cleanUpIsSetUp()) return;
  const older = others.filter((one) => one === wanted);
  if (older.length === others.length) return;
  for (const one of others) if (one !== wanted) await deleteFile(fileOf(one));
  await offer(older);
}
