/** A screenshot or a clip on which the words stand. */
export type Hit = {
  kind: "screenshot" | "recording";
  id: string;
  at: string;
  time_zone: string;
  device: string;
  /** Nothing on a shared device. */
  person: string | null;
  /** Up to 200 characters around the words. */
  text: string;
  /** Whether there is text before that. */
  cut: boolean;
  /** Of a clip: REC-001. */
  number: string | null;
  seconds: number | null;
};
/** `back_to` is how far back it looked when the search took too long to look at everything. */
export type Found = { found: number; more: boolean; back_to: string | null; hits: Hit[] };
/** All the text of one of them. `text` is nothing when the device couldn't read it. */
export type ScreenText = { text: string | null; app?: string | null; screen?: number };

export const screenTextPage = "/mon-ocr";
export const hitsOnAPage = 50;
export const mostHits = 500;
export const notAvailable = {
  screenshot: "Screen text not available for this screenshot.",
  recording: "Screen text not available for this recording.",
};
export const searchAddress = (words: string, page = 1) =>
  `${screenTextPage}?${new URLSearchParams({ q: words, ...(page > 1 && { page: String(page) }) })}`;

/** A letter with its signs, or a digit. The database counts the same ones. */
const letter = "\\p{L}\\p{N}\\p{M}\\u200c\\u200d";
const partsOf = (words: string) => words.toLowerCase().match(new RegExp(`[${letter}]+`, "gu")) ?? [];
/** The words as the search takes them: whatever stands between them doesn't count, and the last may go on. */
const patternOf = (words: string) => {
  const parts = partsOf(words).slice(0, 12);
  return parts.length ? new RegExp(`(?<![${letter}])(${parts.join(`[^${letter}]+`)})`, "giu") : undefined;
};

/** A text in pieces, of which each second one is what was searched for. */
export function piecesOf(text: string, words: string) {
  const pattern = patternOf(words);
  return pattern ? text.split(pattern) : [text];
}

/** Lines on a screen as one line: "ICEGATE · Shipping bill". */
export const inOneLine = ({ text, cut }: Pick<Hit, "text" | "cut">) =>
  [
    cut && "… ",
    text
      .split(/\s*\n\s*/)
      .filter(Boolean)
      .join(" · "),
    text.length >= 200 && " …",
  ]
    .filter(Boolean)
    .join("");
