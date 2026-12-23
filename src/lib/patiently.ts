import { DatabaseRefusal } from "@/lib/database/clients";

/** Something that can be answered no, and won't be answered otherwise a moment later. */
const isFinal = (error: unknown) => error instanceof DatabaseRefusal && error.status >= 400 && error.status < 500;

/**
 * Tries three times in all, for work in the background that has many steps: one busy moment of the database or the file
 * store mustn't throw away the minutes before it.
 */
export async function patiently<T>(work: () => Promise<T>, pauses = [1_000, 4_000]): Promise<T> {
  for (const pause of pauses) {
    try {
      return await work();
    } catch (error) {
      if (isFinal(error)) throw error;
      await new Promise((done) => setTimeout(done, pause));
    }
  }
  return work();
}
