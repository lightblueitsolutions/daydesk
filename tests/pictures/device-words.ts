/**
 * The prototype is frozen and says "PC". DayDesk says "device" since 24 December 2026 (docs/decision-log.md), so the pictures and
 * words are compared with a prototype that says so too. Its number PC-031 is DEV-031 now.
 */
const phrases: [string, string][] = [
  ["Personal and Multi-user PC", "one-person and multi-user device"],
  ["Personal or Multi-user PC", "one-person or multi-user device"],
  ["Personal or Shared PC", "one-person or shared device"],
  ["Personal PC", "one-person device"],
  ["Multi-user or Shared PC", "multi-user or shared device"],
  ["Multi-user PC", "multi-user device"],
  ["Shared PC", "shared device"],
  ["Employee-owned PC", "Employee-owned device"],
  ["PC speaker sound", "sound of the computer"],
  ["per PC whatever its type", "per device however it is used"],
  ["company default for that PC type", "company default for how the device is used"],
  ["on chosen PC types", "on devices used by"],
  ["PC types", "used by"],
  ["PC use", "used by"],
];

// A sentence, a label or a comment begins here.
const begins = /(^|["'`>]|(^|[^\w])(\/\/|\/\*\*?|\*|--) |[.!?] |["'`]\d+ · )$/;

const upper = (words: string) => words[0]!.toUpperCase() + words.slice(1);

/** Changes the words in one line of text or code. Nothing else that has the letters PC in it is touched. */
export function withDevices(line: string) {
  let said = line.replaceAll("All PCs", "All Devices").replaceAll(/\bPC(?=\\'s last screenshot)/g, "device");
  const put = (before: string, after: string) =>
    (said = said.replaceAll(
      new RegExp(`(?<![\\w-])${before}(s?)(?![\\w\\\\-])`, "g"),
      (_, s: string, at: number, all: string) => (begins.test(all.slice(0, at)) ? upper(after) + s : after + s),
    ));
  for (const [before, after] of phrases) put(before, after);
  put("PC", "device");
  return said;
}

const beforeDevice = "pc.use.replace('One person', 'One-person').replace('Several people', 'Multi-user')";

/** The source of the prototype with the words that DayDesk uses now. Its codes and addresses stay. */
export const prototypeInDevices = (source: string) =>
  source
    .split("\n")
    .map(withDevices)
    .join("\n")
    .replaceAll(/PC-(?=\d{3})/g, "DEV-")
    .replaceAll("{ h: 'Use' }", "{ h: 'Used by' }")
    .replaceAll("name, use, ownership", "name, used by, ownership")
    // The list of USB devices names the device it was put in as well.
    .replace("{ h: 'Device' }, { h: 'Device' }, { h: 'Event' }", "{ h: 'Device' }, { h: 'USB device' }, { h: 'Event' }")
    .replaceAll("on {{pc_name}}", "on {{device_name}}")
    .replaceAll("'pc_name'", "'device_name'")
    .replaceAll("pc_name:", "device_name:")
    // The employee reads this one at the computer itself.
    .replaceAll("the work policy on this device", "the work policy on this computer")
    // What a device is used by is a phrase now, and a word of its own before "device".
    .replaceAll("'Personal: one person. Multi-user: one", "'One person: always the same one. Several people: one")
    .replaceAll("'Personal'", "'One person'")
    .replaceAll("'Multi-user'", "'Several people'")
    .replaceAll(/(?<=[{,]\s*)Personal: /g, "'One person': ")
    .replaceAll("${pc.use} device", `\${${beforeDevice}} device`)
    .replaceAll("pc.use + ' device'", `${beforeDevice} + ' device'`);
