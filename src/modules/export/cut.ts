import { numbered } from "./export";

/** One file inside the zip. */
export type Entry = {
  name: string;
  parts: AsyncIterable<string | Uint8Array>;
  /** Packed already, such as a picture. */
  packed?: boolean;
  /** About how large it is. */
  bytes: number;
  /** Where its step goes on after it. It must come back from JSON as it went in. */
  after: unknown;
  /** It belongs to the file before it, so no new part begins with it. */
  stays?: boolean;
};

/** One kind of files, always in the same order. It can go on after any of them. */
export type Step = { name: string; entries: (after: unknown) => AsyncIterable<Entry> };

/** The last file that is in a part. The next part goes on after it. */
export type Reached = { step: string; after: unknown };

type Most = {
  bytes: number;
  files: number;
  /** Whether there is still time for another file. */
  goOn: () => boolean;
};

const MISSING = "Files that are missing.txt";

/**
 * The files of the next part of an export, and how far it came. That is known once all of them were read: null after the
 * last part. `missing` is filled by the steps with what is gone from the store.
 */
export function cutPart(steps: Step[], from: Reached | null, most: Most, missing: string[] = []) {
  let last = from;
  let cut = false;

  async function* entries() {
    const first = from ? steps.findIndex(({ name }) => name === from.step) : 0;
    if (first < 0) throw new Error(`An export can't go on after ${from!.step}`);
    const names = new Set<string>();
    let files = 0;
    let bytes = 0;
    async function* counted(parts: Entry["parts"]) {
      for await (const part of parts) {
        bytes += part.length;
        yield part;
      }
    }
    const own = (name: string) => {
      let free = name;
      for (let number = 2; names.has(free.toLowerCase()); number++) free = numbered(name, number);
      names.add(free.toLowerCase());
      return free;
    };

    async function* fitting() {
      for (const step of steps.slice(first))
        for await (const one of step.entries(step.name === from?.step ? from.after : undefined)) {
          const full = files >= most.files || bytes + one.bytes > most.bytes || !most.goOn();
          if (files && full && !one.stays) {
            cut = true;
            return;
          }
          files++;
          yield { name: own(one.name), parts: counted(one.parts), packed: one.packed };
          last = { step: step.name, after: one.after };
        }
    }
    yield* fitting();
    if (missing.length) {
      const words = ["These files were deleted from DayDesk's file store before they could be exported:", ...missing];
      yield { name: own(MISSING), parts: lines(words) };
    }
  }

  return { entries: entries(), reached: () => (cut ? last : null) };
}

async function* lines(words: string[]) {
  yield words.map((line) => `${line}\r\n`).join("");
}
