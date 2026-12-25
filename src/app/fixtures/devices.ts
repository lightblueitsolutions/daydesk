import {
  whenOf,
  type Account,
  type Hardware,
  type Device,
  type DeviceHistory,
  type DevicePage,
  type DevicesPage,
} from "@/modules/devices/device";

/** The prototype's moment, and its 30 devices as Demo Exports has them in the database. */
export const demoNow = whenOf("2026-12-22T11:40:00+05:30", "Asia/Kolkata");

type Listed = [string, string, Device["use"], Device["ownership"], string | null, string, string];
const listed: Listed[] = [
  ["DEV-001", "DEX-HO-MGT-01", "personal", "company", "Divya Nair", "Head Office", "Management"],
  ["DEV-002", "DEX-HO-SAL-01", "personal", "company", "Rahul Varma", "Head Office", "Sales"],
  ["DEV-003", "DEX-HO-PUR-01", "personal", "company", "Sneha Kurian", "Head Office", "Purchase"],
  ["DEV-004", "DEX-HO-ACC-01", "personal", "company", "Thomas Mathew", "Head Office", "Accounts"],
  ["DEV-005", "DEX-PO-DOC-01", "personal", "company", "Faizal Rahman", "Port Office", "Documentation"],
  ["DEV-006", "DEX-MU-SAL-01", "personal", "company", "Priya Deshpande", "Mumbai Branch", "Sales"],
  ["DEV-007", "DEX-HO-SAL-02", "personal", "company", "Meera Pillai", "Head Office", "Sales"],
  ["DEV-008", "DEX-HO-SAL-03", "personal", "company", "Karthik Iyer", "Head Office", "Sales"],
  ["DEV-009", "DEX-HO-SAL-04", "personal", "company", "Nikhil Das", "Head Office", "Sales"],
  ["DEV-010", "DEX-HO-SAL-05", "personal", "company", "Fathima Noor", "Head Office", "Sales"],
  ["DEV-011", "AYESHA-HOME-PC", "personal", "employee", "Ayesha Siddiqui", "Mumbai Branch", "Sales"],
  ["DEV-012", "DEX-MU-SAL-02", "personal", "company", "Rohan Kulkarni", "Mumbai Branch", "Sales"],
  ["DEV-013", "DEX-HO-PUR-02", "personal", "company", "Vishnu Prasad", "Head Office", "Purchase"],
  ["DEV-014", "DEX-HO-PUR-03", "personal", "company", "Lakshmi Menon", "Head Office", "Purchase"],
  ["DEV-015", "DEX-WH-STO-01", "personal", "company", "Sameer Khan", "Warehouse", "Stores"],
  ["DEV-016", "DEX-HO-ACC-02", "personal", "company", "Joseph Antony", "Head Office", "Accounts"],
  ["DEV-017", "DEX-HO-ACC-03", "personal", "company", "Reshma Krishnan", "Head Office", "Accounts"],
  ["DEV-018", "SANJAY-OWN-PC", "multi_user", "employee", null, "Mumbai Branch", "Accounts"],
  ["DEV-019", "DEX-PO-DOC-02", "multi_user", "company", null, "Port Office", "Documentation"],
  ["DEV-020", "DEX-WH-DIS-01", "personal", "company", "Suresh Babu", "Warehouse", "Dispatch"],
  ["DEV-021", "DEX-WH-STO-02", "personal", "company", "Manoj Kumar", "Warehouse", "Stores"],
  ["DEV-022", "DEX-WH-QC-01", "personal", "company", "Biju George", "Warehouse", "Quality"],
  ["DEV-023", "DEX-HO-FD-01", "shared", "company", null, "Head Office", "Front Desk"],
  ["DEV-024", "DEX-HO-MKT-01", "personal", "company", "Aditya Rao", "Head Office", "Marketing"],
  ["DEV-025", "NEHA-LAPTOP", "personal", "employee", "Neha Bhat", "Head Office", "Marketing"],
  ["DEV-026", "DEEPAK-OWN-PC", "shared", "employee", null, "Port Office", "Dispatch"],
  ["DEV-027", "DEX-WH-DIS-02", "shared", "company", null, "Warehouse", "Dispatch"],
  ["DEV-028", "DEX-MU-FD-01", null, null, null, "Mumbai Branch", "Front Desk"],
  ["DEV-029", "DEX-WH-NEW-07", "shared", "company", null, "Warehouse", "Dispatch"],
  ["DEV-030", "DEX-HO-FD-02", "personal", "company", "Shalini Raj", "Head Office", "Front Desk"],
];

const different: Record<string, Partial<Device>> = {
  "DEV-008": { doing: "idle" },
  "DEV-010": { clockOffsetSeconds: 720 },
  "DEV-012": { lastSeenAt: "2026-12-19T18:52:00+05:30" },
  "DEV-018": { accountCount: 2 },
  "DEV-019": { accountCount: 4, unmatched: 1 },
  "DEV-025": { doing: "not_in_account" },
  "DEV-027": { doing: "idle" },
  "DEV-028": { seat: "unassigned" },
  "DEV-029": { seat: "waiting", lastSeenAt: "2026-12-22T10:58:00+05:30" },
};

/** Made-up device IDs: 16 digits without a pattern, the same each time. Nothing while a device isn't set up. */
const deviceOf = (number: string) => {
  let digits = "";
  for (
    let rest = Number(number.slice("DEV-".length)) * 7919 + 104729;
    digits.length < 16;
    rest = (rest * 48271) % 2147483647
  )
    digits += (rest % 9000) + 1000;
  return digits;
};

/** The prototype's order. */
const locations = ["Head Office", "Port Office", "Warehouse", "Mumbai Branch"];

const demoDevices = listed
  .map(([number, windowsName, use, ownership, person, location, area]): Device => ({
    id: number,
    number,
    type: "computer",
    system: "windows",
    formSet: null,
    description: null,
    windowsName,
    programVersion: "1.4.2",
    seat: "ok",
    use,
    ownership,
    onlySelected: ownership === "employee",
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

export const demoDeviceList: DevicesPage = {
  all: demoDevices.length,
  waiting: 1,
  found: demoDevices.length,
  places: locations.map((location) => {
    const devices = demoDevices.filter((device) => device.location === location);
    return { location, count: devices.length, devices };
  }),
};
export const noDevices: DevicesPage = { all: 0, waiting: 0, found: 0, places: [] };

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

const pages: Record<string, Partial<DevicePage>> = {
  "DEV-010": { hardware: hp, signedIn: "DEMOEXP\\fathima.n", personNumber: "40128708" },
  "DEV-012": { hardware: lenovo, mode: "background", personNumber: "40128782" },
  "DEV-016": {
    hardware: dell,
    mode: "background",
    signedIn: "DEMOEXP\\joseph.a",
    stopsToday: 3,
    personNumber: "40128930",
  },
  "DEV-018": {
    hardware: assembled,
    accounts: accounts(true, ["sanjay.work", "Sanjay Patil", true], ["pooja.work", "Pooja Shetty"]),
  },
  "DEV-019": {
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
  "DEV-023": { hardware: hp, signedIn: "DEMOEXP\\reception" },
  "DEV-025": { hardware: lenovo, personNumber: "40129300", accounts: accounts(true, ["neha.work", null]) },
  "DEV-028": { hardware: hp, signedIn: "DEMOEXP\\frontdesk" },
  "DEV-029": { hardware: hp },
};

/** A company's laptop on which one account is for work, and the others are private. Its program has yet to be updated. */
export const privateLaptop: Partial<DevicePage> = {
  onlySelected: true,
  tellsOwner: false,
  hardware: lenovo,
  personNumber: "40128600",
  accounts: accounts(true, ["DEMOEXP\\rahul.v", null, true]),
};

/** As Demo Exports has them for the devices that a scene shows. */
function shotsOf({ number, use, location }: Device): DevicePage["screenshots"] {
  const plain = { blur: false, off: false };
  if (number === "DEV-023") return { level: "device", minutes: 5, ...plain };
  if (location === "Warehouse") return { level: "location", minutes: 15, ...plain };
  if (location === "Mumbai Branch") return { level: "location", minutes: 10, blur: true, off: false };
  return { level: "default", minutes: use === "shared" ? 15 : 5, ...plain };
}

export function demoDevice(number: string): DevicePage {
  const device = demoDevices.find((one) => one.number === number)!;
  return {
    ...device,
    areaId: device.area,
    personId: device.person,
    personNumber: null,
    personMonitored: device.person ? true : null,
    mode: device.person ? "interactive" : null,
    signedIn: null,
    stopsToday: 0,
    deviceNumber: number === "DEV-028" || number === "DEV-029" ? null : deviceOf(number),
    joinedAt: "2026-11-02T10:12:00+05:30",
    removedAt: null,
    keyCancelled: false,
    installedAgain: false,
    isNow: null,
    maybe: null,
    unsentSince: null,
    tellsOwner: true,
    noticeAt: null,
    accounts: [],
    hardware: null,
    screenshots: device.use && shotsOf(device),
    ...pages[number],
  };
}

/** Who had it: its person since it joined, or each account's, and before a one-person device's person someone who has left. */
export function demoHistory(number: string): DeviceHistory {
  const device = demoDevice(number);
  const spell = (id: number, more: Partial<DeviceHistory["people"][number]>): DeviceHistory["people"][number] => ({
    ...{ id, device: number, kind: "person", account: null, person: null, number: null },
    ...{ from: device.joinedAt, to: null, active: 0, last: null },
    ...more,
  });
  const recent = { active: 2310, last: device.lastSeenAt };
  const people =
    device.seat !== "ok"
      ? []
      : device.use === "shared"
        ? [spell(1, { kind: "shared", ...recent })]
        : device.use === "multi_user"
          ? device.accounts
              .filter(({ person }) => person)
              .map(({ name, person }, place) =>
                spell(place, { kind: "account", account: name, person, number: `4012800${place}`, ...recent }),
              )
          : [
              spell(1, {
                person: device.person,
                number: device.personNumber,
                from: "2026-11-30T09:04:00+05:30",
                ...recent,
              }),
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
        device: number,
        name: device.windowsName,
        joined_at: device.joinedAt,
        removed_at: null,
        last_seen_at: device.lastSeenAt,
      },
    ],
    people,
    more: false,
    since: device.joinedAt,
    counted_from: device.joinedAt,
  };
}
/** Connected once more after a removal, and its minutes are kept for less long than who had it. */
export function oldHistory(number: string): DeviceHistory {
  const history = demoHistory(number);
  const since = "2026-03-04T10:00:00+05:30";
  return {
    joins: [
      ...history.joins,
      {
        device: "DEV-004",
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
        device: "DEV-004",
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

const people = [...new Set([...demoDevices.map(({ person }) => person), "Anjali Thomas"])].filter(
  (name) => name !== null,
);
export const demoChoices = {
  seatFree: { monitored: true, any: true },
  people: people.map((name) => ({ id: name, number: "", name, monitored: true, mode: "background" as const })),
  areas: [...new Set(demoDevices.map(({ location, area }) => `${location} › ${area}`))].map((name) => ({
    id: name,
    name,
  })),
};
