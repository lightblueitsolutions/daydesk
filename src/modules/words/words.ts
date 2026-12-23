/** The words a customer can put in place of DayDesk's own. No other file writes them out; a test looks for that. */
export const renamable = ["location", "area", "team", "project", "task"] as const;
export type Renamable = (typeof renamable)[number];

/** A word at the start of a line and inside a sentence, for one and for more. */
type Forms = { One: string; Many: string; one: string; many: string };
export type Words = Record<Renamable, Forms>;

/** "Job Order" inside a sentence is "job order". "HQ" stays as it is. */
const small = (word: string) => word.replace(/(?<!\p{L})\p{Lu}(?=\p{Ll}|$|\P{L})/gu, (letter) => letter.toLowerCase());

const forms = (One: string, Many: string): Forms => ({ One, Many, one: small(One), many: small(Many) });

/** A good guess, which the customer can correct. */
export function pluralOf(word: string) {
  if (/[^aeiou]y$/i.test(word)) return `${word.slice(0, -1)}ies`;
  return /(?:s|x|z|ch|sh)$/i.test(word) ? `${word}es` : `${word}s`;
}

export const productWords = Object.fromEntries(
  renamable.map((word) => {
    const One = word[0]!.toUpperCase() + word.slice(1);
    return [word, forms(One, pluralOf(One))];
  }),
) as Words;

export type OwnWord = { word: Renamable; singular: string; plural: string };

export const ownWords = (own: OwnWord[]): Words => ({
  ...productWords,
  ...Object.fromEntries(own.map(({ word, singular, plural }) => [word, forms(singular, plural)])),
});
