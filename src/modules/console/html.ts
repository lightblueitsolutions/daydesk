/** A piece of a page that is safe to show as it is. */
export class Html {
  constructor(private readonly text: string) {}
  toString() {
    return this.text;
  }
}

export type Part = Html | string | number | null | undefined | false | Part[];

const harmless: Record<string, string> = { "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" };

function written(part: Part): string {
  if (part === null || part === undefined || part === false) return "";
  if (Array.isArray(part)) return part.map(written).join("");
  return part instanceof Html ? String(part) : String(part).replace(/[&<>"']/g, (sign) => harmless[sign]!);
}

/** Writes a page. Everything put into it is made harmless, unless it is another piece written here. */
export const html = (words: TemplateStringsArray, ...parts: Part[]) =>
  new Html(words.reduce((page, piece, place) => page + written(parts[place - 1]) + piece));

/** Only for fixed text from this folder, never for anything that was typed or read. */
export const raw = (text: string) => new Html(text);
