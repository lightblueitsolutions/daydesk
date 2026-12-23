/** What a person typed as a phone number, the way it is kept: +914840001100. Empty when only the country code is there. */
export function phoneFrom(typed: string) {
  const digits = typed
    .replace(/[\s().-]/g, "")
    .replace(/^00/, "+")
    .replace(/^\+910/, "+91");
  return digits === "+91" ? "" : digits;
}

/** Where the first group of an Indian city number is two digits long. */
const shortCityCodes = /^(11|20|22|33|40|44|79|80)/;

/** A kept number in groups that are easy to read. Numbers of other countries are left as they are. */
export function phoneText(kept: string) {
  const number = /^\+91(\d{10})$/.exec(kept)?.[1];
  if (!number) return kept;
  const cuts =
    /^[6-9]/.test(number) && !shortCityCodes.test(number) ? [5] : shortCityCodes.test(number) ? [2, 6] : [3, 6];
  return ["+91", ...[0, ...cuts].map((cut, place) => number.slice(cut, cuts[place]))].join(" ");
}
