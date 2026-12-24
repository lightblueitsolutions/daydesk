import {
  whenOf,
  type Account,
  type Hardware,
  type Pc,
  type PcHistory,
  type PcPage,
  type PcsPage,
} from "@/modules/pcs/pc";

/** The prototype's moment, and its 30 PCs as Demo Exports has them in the database. */
export const demoNow = whenOf("2026-12-22T11:40:00+05:30", "Asia/Kolkata");

type Listed = [string, string, Pc["use"], Pc["ownership"], string | null, string, string];
const listed: Listed[] = [
  ["PC-001", "DEX-HO-MGT-01", "personal", "company", "Divya Nair", "Head Office", "Management"],
  ["PC-002", "DEX-HO-SAL-01", "personal", "company", "Rahul Varma", "Head Office", "Sales"],
  ["PC-003", "DEX-HO-PUR-01", "personal", "company", "Sneha Kurian", "Head Office", "Purchase"],
  ["PC-004", "DEX-HO-ACC-01", "personal", "company", "Thomas Mathew", "Head Office", "Accounts"],
  ["PC-005", "DEX-PO-DOC-01", "personal", "company", "Faizal Rahman", "Port Office", "Documentation"],
  ["PC-006", "DEX-MU-SAL-01", "personal", "company", "Priya Deshpande", "Mumbai Branch", "Sales"],
  ["PC-007", "DEX-HO-SAL-02", "personal", "company", "Meera Pillai", "Head Office", "Sales"],
  ["PC-008", "DEX-HO-SAL-03", "personal", "company", "Karthik Iyer", "Head Office", "Sales"],
  ["PC-009", "DEX-HO-SAL-04", "personal", "company", "Nikhil Das", "Head Office", "Sales"],
  ["PC-010", "DEX-HO-SAL-05", "personal", "company", "Fathima Noor", "Head Office", "Sales"],
  ["PC-011", "AYESHA-HOME-PC", "personal", "employee", "Ayesha Siddiqui", "Mumbai Branch", "Sales"],
  ["PC-012", "DEX-MU-SAL-02", "personal", "company", "Rohan Kulkarni", "Mumbai Branch", "Sales"],
  ["PC-013", "DEX-HO-PUR-02", "personal", "company", "Vishnu Prasad", "Head Office", "Purchase"],
  ["PC-014", "DEX-HO-PUR-03", "personal", "company", "Lakshmi Menon", "Head Office", "Purchase"],
  ["PC-015", "DEX-WH-STO-01", "personal", "company", "Sameer Khan", "Warehouse", "Stores"],
  ["PC-016", "DEX-HO-ACC-02", "personal", "company", "Joseph Antony", "Head Office", "Accounts"],
  ["PC-017", "DEX-HO-ACC-03", "personal", "company", "Reshma Krishnan", "Head Office", "Accounts"],
  ["PC-018", "SANJAY-OWN-PC", "multi_user", "employee", null, "Mumbai Branch", "Accounts"],
  ["PC-019", "DEX-PO-DOC-02", "multi_user", "company", null, "Port Office", "Documentation"],
  ["PC-020", "DEX-WH-DIS-01", "personal", "company", "Suresh Babu", "Warehouse", "Dispatch"],
  ["PC-021", "DEX-WH-STO-02", "personal", "company", "Manoj Kumar", "Warehouse", "Stores"],
  ["PC-022", "DEX-WH-QC-01", "personal", "company", "Biju George", "Warehouse", "Quality"],
  ["PC-023", "DEX-HO-FD-01", "shared", "company", null, "Head Office", "Front Desk"],
  ["PC-024", "DEX-HO-MKT-01", "personal", "company", "Aditya Rao", "Head Office", "Marketing"],
  ["PC-025", "NEHA-LAPTOP", "personal", "employee", "Neha Bhat", "Head Office", "Marketing"],
  ["PC-026", "DEEPAK-OWN-PC", "shared", "employee", null, "Port Office", "Dispatch"],
  ["PC-027", "DEX-WH-DIS-02", "shared", "company", null, "Warehouse", "Dispatch"],
  ["PC-028", "DEX-MU-FD-01", null, null, null, "Mumbai Branch", "Front Desk"],
  ["PC-029", "DEX-WH-NEW-07", "shared", "company", null, "Warehouse", "Dispatch"],
  ["PC-030", "DEX-HO-FD-02", "personal", "company", "Shalini Raj", "Head Office", "Front Desk"],
];

const different: Record<string, Partial<Pc>> = {
  "PC-008": { doing: "idle" },
  "PC-010": { clockOffsetSeconds: 720 },
  "PC-012": { lastSeenAt: "2026-12-19T18:52:00+05:30" },
  "PC-018": { accountCount: 2 },
  "PC-019": { accountCount: 4, unmatched: 1 },
  "PC-025": { doing: "not_in_account" },
  "PC-027": { doing: "idle" },
  "PC-028": { seat: "unassigned" },
  "PC-029": { seat: "waiting", lastSeenAt: "2026-12-22T10:58:00+05:30" },
};

/** Made-up device IDs: 16 digits without a pattern, the same each time. Nothing while a PC isn't set up. */
const deviceOf = (number: string) => {
  let digits = "";
  for (let rest = Number(number.slice(3)) * 7919 + 104729; digits.length < 16; rest = (rest * 48271) % 2147483647)
    digits += (rest % 9000) + 1000;
  return digits;
};

/** The prototype's order. */
const locations = ["Head Office", "Port Office", "Warehouse", "Mumbai Branch"];

const demoPcs = listed
  .map(([number, windowsName, use, ownership, person, location, area]): Pc => ({
    id: number,
    number,
    windowsName,
    programVersion: "1.4.2",
    seat: "ok",
    use,
    ownership,
    person,
    location,
    area,
    lastSeenAt: "2026-12-22T11:39:00+05:30",
    clockOffsetSeconds: 0,
    accountCount: 0,
    unmatched: 0,
    doing: null,
    ...different[number],
  }))
  .sort((a, b) => locations.indexOf(a.location!) - locations.indexOf(b.location!));

export const demoPcList: PcsPage = {
  all: demoPcs.length,
  waiting: 1,
  found: demoPcs.length,
  places: locations.map((location) => {
    const pcs = demoPcs.filter((pc) => pc.location === location);
    return { location, count: pcs.length, pcs };
  }),
};
export const noPcs: PcsPage = { all: 0, waiting: 0, found: 0, places: [] };

/** Made up like the device IDs, in the form that makers use. */
const uuidOf = (words: string) => {
  let digits = "";
  for (let rest = words.length * 104729; digits.length < 32; rest = (rest * 48271) % 2147483647)
    digits += (rest % 65536).toString(16).toUpperCase().padStart(4, "0");
  return digits.replace(/(.{8})(.{4})(.{4})(.{4})(.{12})/, "$1-$2-$3-$4-$5");
};

const hardware = (
  form: NonNullable<Hardware["form"]>,
  words: string,
  memoryGb: number,
  disk: number,
  display: NonNullable<Hardware["displays"]>[number],
  displays = 1,
) => {
  const [windows, make, model, processor, graphics] = words.split("|") as [string, string, string, string, string];
  return {
    windows,
    form,
    make,
    model: model || null,
    processor,
    memoryMb: memoryGb * 1024,
    disks: [{ gb: disk, kind: "SSD" }],
    graphics,
    displays: Array.from({ length: displays }, () => display),
    uuid: uuidOf(words),
    changedAt: null,
  } satisfies Hardware;
};
const dell = hardware(
  "desktop",
  "Windows 11 Pro 23H2|Dell|OptiPlex 7010|Intel Core i5-13500|Intel UHD 770",
  16,
  512,
  { inches: 24, width: 1920, height: 1080 },
  2,
);
const lenovo = hardware(
  "laptop",
  "Windows 11 Pro 23H2|Lenovo|ThinkPad E14 Gen 5|Intel Core i5-1335U|Intel Iris Xe",
  16,
  512,
  {
    inches: 14,
    width: 1920,
    height: 1200,
  },
);
const hp = hardware("mini", "Windows 10 Pro 22H2|HP|ProDesk 400 G9|Intel Core i3-12100|Intel UHD 730", 8, 256, {
  inches: 22,
  width: 1920,
  height: 1080,
});

const assembled = hardware(
  "desktop",
  "Windows 11 Home 23H2|Assembled||AMD Ryzen 7 5700G|NVIDIA RTX 3060",
  32,
  1024,
  { inches: 27, width: 2560, height: 1440 },
  2,
);

const ownBackground = ["Ravi Shankar", "Pooja Shetty"];
const accounts = (work: boolean, ...listed: [name: string, person: string | null, inUse?: boolean][]) =>
  listed.map(([name, person, inUse = false]): Account => ({
    id: name,
    name,
    work,
    personId: person,
    person,
    mode: person ? (ownBackground.includes(person) ? "background" : "interactive") : null,
    ownMode: ownBackground.includes(person ?? ""),
    monitored: person ? true : null,
    inUse,
    noticeAt: null,
  }));

const pages: Record<string, Partial<PcPage>> = {
  "PC-010": { hardware: hp, signedIn: "DEMOEXP\\fathima.n", personNumber: "40128708" },
  "PC-012": { hardware: lenovo, mode: "background", personNumber: "40128782" },
  "PC-016": {
    hardware: dell,
    mode: "background",
    signedIn: "DEMOEXP\\joseph.a",
    stopsToday: 3,
    personNumber: "40128930",
  },
  "PC-018": {
    hardware: assembled,
    accounts: accounts(true, ["sanjay.work", "Sanjay Patil", true], ["pooja.work", "Pooja Shetty"]),
  },
  "PC-019": {
    hardware: dell,
    signedIn: "DEMOEXP\\anjali.t",
    accounts: accounts(
      false,
      ["DEMOEXP\\anjali.t", "Anjali Thomas", true],
      ["DEMOEXP\\ravi.s", "Ravi Shankar"],
      ["DEMOEXP\\deepak.n", "Deepak Nambiar"],
      ["DEMOEXP\\temp.user", null],
    ),
  },
  "PC-023": { hardware: hp, signedIn: "DEMOEXP\\reception" },
  "PC-025": { hardware: lenovo, personNumber: "40129300", accounts: accounts(true, ["neha.work", null]) },
  "PC-028": { hardware: hp, signedIn: "DEMOEXP\\frontdesk" },
  "PC-029": { hardware: hp },
};

/** As Demo Exports has them for the PCs that a scene shows. */
function shotsOf({ number, use, location }: Pc): PcPage["screenshots"] {
  const plain = { blur: false, off: false };
  if (number === "PC-023") return { level: "pc", minutes: 5, ...plain };
  if (location === "Warehouse") return { level: "location", minutes: 15, ...plain };
  if (location === "Mumbai Branch") return { level: "location", minutes: 10, blur: true, off: false };
  return { level: "default", minutes: use === "shared" ? 15 : 5, ...plain };
}

export function demoPc(number: string): PcPage {
  const pc = demoPcs.find((one) => one.number === number)!;
  return {
    ...pc,
    areaId: pc.area,
    personId: pc.person,
    personNumber: null,
    personMonitored: pc.person ? true : null,
    mode: pc.person ? "interactive" : null,
    signedIn: null,
    stopsToday: 0,
    deviceNumber: number === "PC-028" || number === "PC-029" ? null : deviceOf(number),
    joinedAt: "2026-11-02T10:12:00+05:30",
    removedAt: null,
    keyCancelled: false,
    installedAgain: false,
    isNow: null,
    maybe: null,
    unsentSince: null,
    noticeAt: null,
    accounts: [],
    hardware: null,
    screenshots: pc.use && shotsOf(pc),
    ...pages[number],
  };
}

/** Who had it: its person since it joined, or each account's, and before a Personal PC's person someone who has left. */
export function demoHistory(number: string): PcHistory {
  const pc = demoPc(number);
  const spell = (id: number, more: Partial<PcHistory["people"][number]>): PcHistory["people"][number] => ({
    ...{ id, pc: number, kind: "person", account: null, person: null, number: null },
    ...{ from: pc.joinedAt, to: null, active: 0, last: null },
    ...more,
  });
  const recent = { active: 2310, last: pc.lastSeenAt };
  const people =
    pc.seat !== "ok"
      ? []
      : pc.use === "shared"
        ? [spell(1, { kind: "shared", ...recent })]
        : pc.use === "multi_user"
          ? pc.accounts
              .filter(({ person }) => person)
              .map(({ name, person }, place) =>
                spell(place, { kind: "account", account: name, person, number: `4012800${place}`, ...recent }),
              )
          : [
              spell(1, { person: pc.person, number: pc.personNumber, from: "2026-11-30T09:04:00+05:30", ...recent }),
              spell(2, {
                person: "Hari Krishnan",
                to: "2026-11-28T18:10:00+05:30",
                active: 7185,
                last: "2026-11-28T17:56:00+05:30",
              }),
            ];
  return {
    joins: [
      {
        pc: number,
        name: pc.windowsName,
        joined_at: pc.joinedAt,
        removed_at: null,
        last_seen_at: pc.lastSeenAt,
      },
    ],
    people,
    more: false,
    since: pc.joinedAt,
    counted_from: pc.joinedAt,
  };
}
/** Connected once more after a removal, and its minutes are kept for less long than who had it. */
export function oldHistory(number: string): PcHistory {
  const history = demoHistory(number);
  const since = "2026-03-04T10:00:00+05:30";
  return {
    joins: [
      ...history.joins,
      {
        pc: "PC-004",
        name: "DEX-HO-OLD-04",
        joined_at: since,
        removed_at: "2026-10-30T17:20:00+05:30",
        last_seen_at: "2026-10-30T17:19:00+05:30",
      },
    ],
    people: [
      ...history.people,
      {
        ...history.people[1]!,
        id: 3,
        pc: "PC-004",
        person: "Leela Mohan",
        from: since,
        to: "2026-10-30T17:20:00+05:30",
        last: "2026-10-30T17:02:00+05:30",
      },
    ],
    more: true,
    since,
    counted_from: "2026-06-01T09:00:00+05:30",
  };
}

const people = [...new Set([...demoPcs.map(({ person }) => person), "Anjali Thomas"])].filter((name) => name !== null);
export const demoChoices = {
  people: people.map((name) => ({ id: name, number: "", name, monitored: true, mode: "background" as const })),
  areas: [...new Set(demoPcs.map(({ location, area }) => `${location} › ${area}`))].map((name) => ({ id: name, name })),
};
