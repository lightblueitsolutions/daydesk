import type { Wall, WallPc } from "@/modules/live/live";
import { demoPcList } from "./pcs";
import { small } from "./shots";

/** What is in front on each PC in the prototype. */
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

/** The first person of each PC with more than one. */
const first: Record<string, string> = { "PC-018": "Sanjay Patil", "PC-019": "Anjali Thomas" };
const twoScreens = ["PC-002", "PC-004", "PC-007", "PC-017", "PC-024"];

const onTheWall = inFront
  .flatMap(([name, title, numbers]) => numbers.split(" ").map((number) => ({ number: `PC-${number}`, name, title })))
  .sort((a, b) => a.number.localeCompare(b.number))
  .map(({ number, name, title }): WallPc => {
    const pc = demoPcList.places.flatMap(({ pcs }) => pcs).find((one) => one.number === number)!;
    return {
      ...pc,
      seat: "ok",
      screens: twoScreens.includes(number) ? 2 : 1,
      who: first[number] ?? pc.person,
      mayWatch: pc.doing !== "not_in_account",
      notMonitored: false,
      shotsOff: false,
      shot: {
        at: number === "PC-012" ? pc.lastSeenAt! : "2026-12-22T11:40:00+05:30",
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
  pcs: onTheWall,
};
const [one, two, three, four, , , , , , , , off] = onTheWall as [WallPc, WallPc, WallPc, WallPc, ...WallPc[]];
/** What the prototype doesn't show: a PC without a picture, one that the reader may not watch now, someone who
 * isn't monitored, blur, and a second page. */
export const oddWall: Wall = {
  ...demoWall,
  open: 25,
  found: 60,
  pcs: [
    { ...one, shot: null },
    { ...two, mayWatch: false },
    { ...three, shot: { ...three.shot!, blurred: true, app: null } },
    { ...four, mayWatch: false, notMonitored: true },
    { ...off!, shot: null },
  ],
};
export const noWall: Wall = { open: 0, mayOpenShots: true, places: [], all: 0, found: 0, pcs: [] };
export const demoFour = onTheWall.slice(0, 4);
