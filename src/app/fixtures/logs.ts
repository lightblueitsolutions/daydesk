import type {
  Connection,
  Copy,
  Peripherals,
  Log,
  Network,
  DeviceLogs,
  Scan,
  SignIns,
  Snapshot,
  Usb,
} from "@/modules/device-logs/logs";
import { isOnline } from "@/modules/devices/device";
import type { Print, Prints } from "@/modules/printing/prints";
import type { Found, Hit } from "@/modules/screen-text/found";
import { demoNow, demoDevice } from "./devices";

const when = (at: string) => ({ at: `2026-12-${at}:00+05:30`, time_zone: "Asia/Kolkata" });

const hit = (at: string, person: string | null, device: string, text: string, more: Partial<Hit> = {}): Hit => ({
  kind: "screenshot",
  id: `hit-${at}`,
  ...when(at),
  person,
  device,
  text,
  cut: false,
  number: null,
  seconds: null,
  ...more,
});
/** The prototype's results for "shipping bill". */
export const demoHits: Found = {
  found: 3,
  more: false,
  back_to: null,
  hits: [
    hit("21T10:12", "Anjali Thomas", "DEV-019", "ICEGATE\nShipping bill SB-77120\nSubmission failed, retry"),
    hit("21T11:40", "Karthik Iyer", "DEV-008", "Proforma invoice PI-2291\nshipping bill reference pending"),
    hit("20T16:02", "Ravi Shankar", "DEV-019", "Packing list PL-0912\nshipping bill no. 77098"),
  ],
};
/** What the prototype doesn't show: a clip, a shared device, a long text and a second page. */
export const oddHits: Found = {
  found: 500,
  more: true,
  back_to: null,
  hits: [
    hit("22T11:02", null, "DEV-023", "Shipping\n  BILL: copy for the visitor"),
    hit("22T10:40", "Karthik Iyer", "DEV-008", `${"x".repeat(60)} shipping bill ${"y".repeat(125)}`, { cut: true }),
    hit("21T15:22", "Anjali Thomas", "DEV-019", "Shipping bill", {
      kind: "recording",
      number: "REC-301",
      seconds: 120,
    }),
    ...demoHits.hits,
  ],
};
export const noHits: Found = { found: 0, more: false, back_to: null, hits: [] };
/** The words are on too many screens to look at all of them. */
export const someHits: Found = { ...demoHits, back_to: "2026-12-20T16:00:00+05:30" };

const print = (at: string, device: string, person: string | null, more: Partial<Print>): Print => ({
  id: `print-${at}`,
  ...when(at),
  device,
  use: person ? "personal" : "shared",
  person,
  document: null,
  printer: "HO-Colour-MFP",
  pages: 1,
  copies: 1,
  colour: false,
  app: "Microsoft Excel",
  images: "here",
  ...more,
});
/** The prototype's print jobs. */
export const demoPrints: Prints = {
  found: 5,
  more: false,
  rows: [
    print("21T10:14", "DEV-019", "Anjali Thomas", {
      document: "Shipping bill SB-77120.pdf",
      printer: "Port-Laser-01",
      pages: 3,
      copies: 2,
      app: "Adobe Acrobat",
    }),
    print("21T11:40", "DEV-008", "Karthik Iyer", {
      document: "Proforma invoice PI-2291.docx",
      pages: 2,
      colour: true,
      app: "Microsoft Word",
    }),
    print("21T15:02", "DEV-017", "Reshma Krishnan", { document: "GSTR-1 working Dec.xlsx", pages: 6 }),
    print("21T16:30", "DEV-023", null, {
      document: "Visitor pass.pdf",
      printer: "Reception-Inkjet",
      colour: true,
      app: "Adobe Acrobat",
      images: "not_available",
    }),
    print("22T09:21", "DEV-020", "Suresh Babu", {
      document: "Dispatch challan DC-3391.xlsx",
      printer: "WH-Dot-Matrix",
      copies: 3,
      images: "not_available",
    }),
  ],
};
/** What the prototype doesn't show: images on their way or too old, a job that says little, and a second page. */
export const oddPrints: Prints = {
  found: 1000,
  more: true,
  rows: [
    print("22T11:39", "DEV-008", "Karthik Iyer", {
      document: `${"A very long document name ".repeat(9)}.pdf`,
      images: "coming",
    }),
    print("22T11:02", "DEV-016", null, {
      use: "multi_user",
      app: null,
      printer: "Microsoft Print to PDF",
      images: "deleted",
    }),
    ...demoPrints.rows,
  ],
};
export const noPrints: Prints = { found: 0, more: false, rows: [] };
/** For a role that sees the log but not the page images. */
export const lockedPrints: Prints = { ...demoPrints, rows: demoPrints.rows.map((row) => ({ ...row, images: null })) };

const note = (at: string, person: string | null, device: string) => ({
  id: `${device} ${at}`,
  ...when(at),
  person,
  device,
});
const log = <Row>(...rows: Row[]): Log<Row> => ({ found: rows.length, more: false, rows });
const counts = { usb: 3, scans: 2, clipboard: 3 };
/** The prototype's USB devices, in its own order. */
export const demoUsb: Peripherals = {
  show: "usb",
  counts: { ...counts, clipboard: 0 },
  clipboard_on: false,
  ...log<Usb>(
    { ...note("21T11:12", "Aditya Rao", "DEV-024"), usb_device: "SanDisk Ultra 64 GB", event: "plugged_in" },
    { ...note("21T11:58", "Aditya Rao", "DEV-024"), usb_device: "SanDisk Ultra 64 GB", event: "removed" },
    { ...note("21T16:05", "Sameer Khan", "DEV-015"), usb_device: "Generic USB drive 16 GB", event: "plugged_in" },
  ),
};
export const demoScans: Peripherals = {
  ...demoUsb,
  show: "scans",
  ...log<Scan>(
    {
      ...note("21T10:02", "Anjali Thomas", "DEV-019"),
      scanner: "Port-Laser-01",
      app: "Windows Scan",
      file: "Scan_BL_draft_0001.pdf",
    },
    {
      ...note("21T14:44", "Vishnu Prasad", "DEV-013"),
      scanner: "HO-Colour-MFP",
      app: "Windows Scan",
      file: "FSSAI_certificate_grower7.pdf",
    },
  ),
};
const copies = log<Copy>(
  {
    ...note("21T11:31", "Karthik Iyer", "DEV-008"),
    text: "Consignee: Gulf Harbour Foods LLC, Warehouse 14, Jebel Ali Free Zone (sample)",
    image: false,
  },
  {
    ...note("21T14:02", "Reshma Krishnan", "DEV-017"),
    text: "Invoice DEX/2026/1187 taxable value 4,82,500.00",
    image: false,
  },
  { ...note("21T15:47", "Vishnu Prasad", "DEV-013"), text: null, image: true },
);
export const demoCopies: Peripherals = { show: "clipboard", counts, clipboard_on: true, ...copies };
/** Switched off, and nothing was ever logged. */
export const noCopies: Peripherals = { ...demoUsb, show: "clipboard", ...log<Copy>() };
export const noUsb: Peripherals = { ...demoUsb, counts: { usb: 0, scans: 0, clipboard: 0 }, ...log<Usb>() };
/** For a role without the right to screen text. */
export const lockedCopies: Peripherals = {
  show: "clipboard",
  counts: { usb: 3, scans: null, clipboard: null },
  clipboard_on: true,
  rows: null,
};
/** What the prototype doesn't show: switched off again, a long text without a space, nobody's, and a second page. */
export const oddCopies: Peripherals = {
  ...demoCopies,
  counts: { ...counts, clipboard: 1000 },
  clipboard_on: false,
  found: 1000,
  more: true,
  rows: [
    { ...note("22T11:02", null, "DEV-023"), text: `${"x".repeat(500)} ${"words ".repeat(80)}`, image: false },
    ...copies.rows,
  ],
};
export const oddScans: Peripherals = {
  ...demoScans,
  ...log<Scan>({ ...note("22T11:02", null, "DEV-023"), scanner: "Reception-Inkjet", app: null, file: null }),
};

const [office, mumbai, store] = ["DEX-OFFICE", "DEX-MUM-5G", "DEX-WH"];
/** Which network each device of the prototype is on. The rest are on the office's cable. */
const networks: Record<string, [Connection["kind"], string]> = {
  "DEV-001": ["wifi", office],
  "DEV-005": ["wifi", office],
  "DEV-006": ["wifi", mumbai],
  "DEV-011": ["cable", mumbai],
  "DEV-012": ["wifi", mumbai],
  "DEV-015": ["cable", store],
  "DEV-018": ["cable", mumbai],
  "DEV-020": ["cable", store],
};
const connection = (device: string, more: Partial<Connection>): Connection => {
  const { windowsName, use, ownership, location, area, person } = demoDevice(device);
  const made = device.endsWith("2")
    ? (["laptop", "Lenovo", "ThinkPad E14 Gen 5"] as const)
    : (["desktop", "Dell", "OptiPlex 7010"] as const);
  const [form, make, model] = ownership === "employee" ? ([null, null, null] as const) : made;
  return {
    ...{ id: device, device, device_name: windowsName, use, ownership, form, make, model, person },
    ...{ location: location!, area: area!, time_zone: "Asia/Kolkata", kind: "wifi", name: null },
    ...{ at: "2026-12-22T09:02:00+05:30", to: null, state: "on", until: demoNow.now },
    ...more,
  };
};
const connectionsOf = (device: string): Connection[] => {
  const [kind, name] = networks[device] ?? ["cable", office];
  const back = "2026-12-22T08:00:15+05:30";
  const isOn = isOnline(demoDevice(device), demoNow);
  return [
    connection(device, {
      ...{ id: `${device} on`, kind, name },
      ...(!isOn && { at: "2026-12-19T09:05:00+05:30", state: "offline", until: demoDevice(device).lastSeenAt }),
    }),
    connection(device, {
      ...{ id: `${device} off`, kind: "drop", at: "2026-12-22T07:58:05+05:30", to: back, state: "ended", until: back },
      ...(!isOn && {
        ...{ at: "2026-12-19T08:02:00+05:30", to: "2026-12-19T09:05:00+05:30", until: "2026-12-19T09:05:00+05:30" },
      }),
    }),
  ];
};
/** Its first 14 devices. */
const firstDevices = Array.from({ length: 14 }, (_, n) => `DEV-${String(n + 1).padStart(3, "0")}`);
export const demoConnections: Network = {
  ...log(...firstDevices.flatMap(connectionsOf).sort((a, b) => b.at.localeCompare(a.at))),
  today: { cable: 9, wifi: 4, drops: 13, drop_devices: 13, drop_seconds: 13 * 130, networks: 2 },
};
/** One without a known end, one that went on for weeks, a long time without internet, and a shared device that tells little. */
export const oddConnections: Network = {
  found: 10000,
  more: true,
  rows: [
    connection("DEV-023", { id: "1", name: "x".repeat(32), form: null, make: null, model: null }),
    connection("DEV-020", {
      ...{ id: "2", kind: "drop", state: "ended", at: "2026-12-22T06:30:00+05:30" },
      ...{ to: "2026-12-22T08:45:00+05:30", until: "2026-12-22T08:45:00+05:30" },
    }),
    connection("DEV-020", { id: "3", kind: "cable", name: store, state: "lost", until: null }),
    connection("DEV-020", {
      ...{ id: "4", kind: "cable", name: store, form: null, state: "ended", at: "2026-12-02T09:02:00+05:30" },
      ...{ to: "2026-12-19T06:30:00+05:30", until: "2026-12-19T06:30:00+05:30" },
    }),
  ],
  today: { cable: 0, wifi: 1, drops: 1, drop_devices: 1, drop_seconds: 8100, networks: 1 },
};
export const noConnections: Network = {
  ...log<Connection>(),
  today: { cable: 0, wifi: 0, drops: 0, drop_devices: 0, drop_seconds: 0, networks: 0 },
};

const snapshot = (time: string, place: string | null) => ({
  ...note(`21T${time}`, "Ayesha Siddiqui", "DEV-011"),
  place,
});
export const demoSnapshots = log<Snapshot>(
  snapshot("09:31", "Thane, Maharashtra"),
  snapshot("13:31", "Thane, Maharashtra"),
  snapshot("17:31", null),
);
export const noSnapshots = log<Snapshot>();

export const demoSignIns = log<SignIns>(
  { ...note("21T09:14", null, "DEV-022"), account: "DEMOEXP\\biju.g", attempts: 3 },
  { ...note("20T22:31", null, "DEV-016"), account: "DEMOEXP\\joseph.a", attempts: 1 },
);
export const oddSignIns = log<SignIns>({ ...note("22T09:14", null, "DEV-022"), account: null, attempts: 41 });
export const noSignIns = log<SignIns>();

/** What the prototype's page of one device shows. Nothing of a device that records nothing, or that has private accounts. */
export const demoDeviceLogs = (device: string): DeviceLogs => ({
  network: ["DEV-002", "DEV-025", "DEV-028", "DEV-029"].includes(device) ? [] : connectionsOf(device),
  recent: [
    ...demoPrints.rows
      .filter((row) => row.device === device)
      .map(({ id, at, document }) => ({ kind: "print" as const, id, at, document })),
    ...demoSignIns.rows
      .filter((row) => row.device === device)
      .map(({ id, at, attempts }) => ({ kind: "sign_ins" as const, id, at, attempts })),
  ],
});
