import type { Wall, WallDevice } from "@/modules/live/live";
import { demoDeviceList } from "./devices";
import { small } from "./shots";

/** What is in front on each device in the prototype. */
const inFront = [
  ["Microsoft Outlook", "Visitor log", "001 023 026"],
  ["Microsoft Outlook", "Inbox · Enquiry from Gulf Harbour Foods", "002 006 007 010"],
  ["Microsoft Excel", "Supplier comparison Dec.xlsx", "003 013 014"],
  ["Tally Prime", "Day book", "004 016 017 018"],
  ["icegate.gov.in", "ICEGATE · Shipping bill", "005 019"],
  ["Microsoft Excel", "Price list Jan 2027.xlsx", "008 009 011"],
  ["Windows", "Desktop", "012 025 028"],
  ["Microsoft Excel", "Stock register.xlsx", "015 020 021 022 027"],
  ["Adobe Photoshop", "Catalogue cover v3.psd", "024"],
  ["Microsoft Excel", "Courier register.xlsx", "030"],
] as const;

/** The first person of each device with more than one. */
const first: Record<string, string> = { "DEV-018": "Sanjay Patil", "DEV-019": "Anjali Thomas" };
const twoScreens = ["DEV-002", "DEV-004", "DEV-007", "DEV-017", "DEV-024"];

const onTheWall = inFront
  .flatMap(([name, title, numbers]) => numbers.split(" ").map((number) => ({ number: `DEV-${number}`, name, title })))
  .sort((a, b) => a.number.localeCompare(b.number))
  .map(({ number, name, title }): WallDevice => {
    const device = demoDeviceList.places.flatMap(({ devices }) => devices).find((one) => one.number === number)!;
    return {
      ...device,
      seat: "ok",
      screens: twoScreens.includes(number) ? 2 : 1,
      who: first[number] ?? device.person,
      mayWatch: device.doing !== "not_in_account",
      notMonitored: false,
      shotsOff: false,
      shot: {
        at: number === "DEV-012" ? device.lastSeenAt! : "2026-12-22T11:40:00+05:30",
        small,
        blurred: false,
        app: { name, title },
      },
    };
  });

/** The prototype's wall. */
export const demoWall: Wall = {
  open: 22,
  mayOpenShots: true,
  places: ["Head Office", "Port Office", "Warehouse", "Mumbai Branch"].map((name) => ({ id: name, name })),
  all: onTheWall.length,
  found: onTheWall.length,
  devices: onTheWall,
};
const [one, two, three, four, , , , , , , , off] = onTheWall as [
  WallDevice,
  WallDevice,
  WallDevice,
  WallDevice,
  ...WallDevice[],
];
/** What the prototype doesn't show: a device without a picture, one that the reader may not watch now, someone who
 * isn't monitored, blur, and a second page. */
export const oddWall: Wall = {
  ...demoWall,
  open: 25,
  found: 60,
  devices: [
    { ...one, shot: null },
    { ...two, mayWatch: false },
    { ...three, shot: { ...three.shot!, blurred: true, app: null } },
    { ...four, mayWatch: false, notMonitored: true },
    { ...off!, shot: null },
  ],
};
export const noWall: Wall = { open: 0, mayOpenShots: true, places: [], all: 0, found: 0, devices: [] };
export const demoFour = onTheWall.slice(0, 4);
