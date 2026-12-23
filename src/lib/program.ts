import "server-only";

/** `bytes` is the size of the file, and `packed` how much of it has to be fetched. */
export type Program = { version: string; bytes: number; packed: number };

export const isVersion = (typed: string) => /^\d{1,5}\.\d{1,5}\.\d{1,5}$/.test(typed);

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

/** Waits 15 seconds for the answer to begin. What it holds may take minutes. */
async function ask(address: string) {
  const patience = new AbortController();
  const enough = setTimeout(() => patience.abort(), 15_000);
  const answer = await fetch(address, { cache: "no-store", signal: patience.signal }).finally(() =>
    clearTimeout(enough),
  );
  if (answer.ok && answer.body) return answer;
  await answer.body?.cancel();
  if (answer.status === 404) return undefined;
  throw new Error(`The program's releases answered ${answer.status}.`);
}

/** The newest version of the Windows program, or nothing when there is none. */
export async function newestProgram(): Promise<Program | undefined> {
  const from = releases();
  const answer = from && (await ask(`${from}/latest/download/program.json`));
  if (!answer) return undefined;
  const { version, bytes, packed } = (await answer.json()) as Program;
  if (!isVersion(version) || !Number.isSafeInteger(bytes) || !Number.isSafeInteger(packed))
    throw new Error("The program's release can't be read.");
  return { version, bytes, packed };
}

/** The file of one version as it comes in, packed with gzip: 170 MB travel as 70. */
export async function openProgram(version: string) {
  const answer = await ask(`${releases()}/download/windows-v${version}/DayDeskDeviceManager.exe.gz`);
  if (!answer) throw new Error(`There is no file of version ${version}.`);
  return answer.body;
}
