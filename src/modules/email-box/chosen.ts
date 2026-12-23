/** Who gets an email: someone of the company, kept as the person, or an address outside it. */
export type Chosen = { user: string; name: string; email: string } | { email: string };
/** What the database is given. */
export type Recipient = { user: string } | { email: string };
export type FoundPeople = { people: { id: string; name: string; email: string; title: string | null }[]; more: number };

export const isAddress = (typed: string) =>
  /^[^@\s,;<>"]+@[^@\s,;<>"]+\.[^@\s,;<>"]+$/.test(typed) && typed.length <= 254;

export const isSame = (one: string, other: string) => one.toLowerCase() === other.toLowerCase();
export const isChosen = (chosen: Chosen[], address: string) => chosen.some(({ email }) => isSame(email, address));
export const withChosen = (chosen: Chosen[], one: Chosen) => (isChosen(chosen, one.email) ? chosen : [...chosen, one]);
export const isOutside = (one: Chosen) => !("user" in one);

/** What can be picked for what is typed: the people who fit, and the address itself when it is nobody's yet. */
export function optionsFor(typed: string, people: FoundPeople["people"], chosen: Chosen[]): Chosen[] {
  const left = people.filter(({ email }) => !isChosen(chosen, email));
  const isNobodys = isAddress(typed) && !isChosen(chosen, typed) && !left.some(({ email }) => isSame(email, typed));
  return [...left.map(({ id, name, email }) => ({ user: id, name, email })), ...(isNobodys ? [{ email: typed }] : [])];
}

/** Addresses that were pasted or typed with a comma or semicolon between them, and what isn't one. */
export function splitTyped(typed: string) {
  const parts = typed
    .split(/[,;]/)
    .map((part) => part.trim())
    .filter(Boolean);
  return { addresses: parts.filter(isAddress), rest: parts.filter((part) => !isAddress(part)).join(" ") };
}

/** What the box sends with its form. A whole address that was left in it counts; half a name is refused, and named. */
export function recipientsFrom(typed: FormData, name: string, nobody: string): Recipient[] | { problem: string } {
  const chosen = JSON.parse(String(typed.get(name) || "[]")) as Chosen[];
  const left = String(typed.get(`${name}_typed`) ?? "").trim();
  if (left && !isAddress(left)) return { problem: `'${left}' is not a person or a full email address.` };
  const all = left ? withChosen(chosen, { email: left }) : chosen;
  if (!all.length) return { problem: nobody };
  return all.map((one) => ("user" in one ? { user: one.user } : { email: one.email }));
}

/** The words of a text, each with whether it is what was typed. */
export function matched(text: string, typed: string) {
  const parts = typed
    .trim()
    .split(/\s+/)
    .filter(Boolean)
    .map((part) => part.replace(/[.*+?^${}()|[\]\\]/g, "\\$&"));
  if (!parts.length) return [{ text, is: false }];
  return text
    .split(new RegExp(`(${parts.join("|")})`, "ig"))
    .map((part, place) => ({ text: part, is: place % 2 === 1 }))
    .filter((part) => part.text);
}
