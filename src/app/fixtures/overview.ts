import type { Figures, Listed } from "@/modules/activity/day";
import type { Board, MyDay, MyFigures, Place, Status, Summary, PlacesMenu } from "@/modules/overview/overview";
import { demoDeviceList } from "./devices";
import taken from "./overview.json";

/** The prototype's own numbers for Monday 21 and Tuesday 22 December 2026. */
const moment = (time: string, day = "2026-12-21") => `${day}T${time}:00+05:30`;
const today = "2026-12-22";
const zone = "Asia/Kolkata";

type Row = [string, string, string, string, Status, [string, string, number, number, number] | null, string | null];

const figures = ([first, last, worked, idle, productive]: NonNullable<Row[5]>): Figures => ({
  state: "complete",
  first_at: moment(first),
  last_at: moment(last),
  worked,
  idle,
  idle_discarded: false,
  break: 0,
  private: 0,
  productive,
  unproductive: 0,
  keys: 0,
  typing_keys: 0,
  typing: 0,
  clicks: 0,
  mouse: 0,
  extra: 0,
  late: null,
  shift_from: null,
  shift_to: null,
});

const rows = (taken.rows as Row[]).map(([number, name, title, area, status, day, marks]) => ({
  number,
  name,
  title,
  area,
  time_zone: zone,
  status,
  day: day && figures(day),
  marks,
  begins: 120,
}));
const worked = rows.filter(({ day }) => day);
const mean = (of: number[]) => Math.round(of.reduce((sum, one) => sum + one, 0) / of.length);
const shifts: Record<string, string> = taken.shifts;

const noted = taken.late.map((number) => {
  const { name, status, day } = rows.find((row) => row.number === number)!;
  const [from, to] = shifts[number]!.split(" ")[1]!.split("–");
  return {
    number,
    name,
    time_zone: zone,
    status,
    first_at: day?.first_at ?? null,
    shift_from: day && moment(from!),
    shift_to: day && moment(to!),
    last_seen_at: day ? null : moment("18:52", "2026-12-19"),
  };
});

type Flag = NonNullable<Summary["flags"]>["lines"][number];
const flag = (who: string, code: string, app: string | null, minutes: number, tier: Flag["tier"]): Flag => ({
  id: `${code} ${app}`,
  who,
  code,
  app,
  minutes,
  tier,
  limit: tier === "not_allowed" ? 2 : 10,
});
export const demoSummary: Summary = {
  teams: taken.teams.map((name) => ({ id: name, name })),
  manages_no_team: false,
  people: rows.length,
  worked: worked.length,
  average: mean(worked.map(({ day }) => day!.worked)),
  productive: mean(worked.map(({ day }) => (day!.productive / day!.worked) * 100)),
  late: rows.filter(({ status }) => status === "late").length,
  noted: noted.length,
  quiet: false,
  silent: 0,
  rows,
  late_or_missing: noted,
  flags: {
    found: 6,
    lines: [
      flag("Karthik Iyer", "P001-TSK-004", "youtube.com", 6, "not_allowed"),
      flag("Karthik Iyer", "P001-TSK-004", "web.whatsapp.com", 14, "allowed_not_expected"),
      flag("Reshma Krishnan", "P003-TSK-001", "Google Chrome", 18, "allowed_not_expected"),
      flag("Anjali Thomas", "P009-TSK-003", "instagram.com", 3, "not_allowed"),
      flag("Sanjay Patil", "P003-TSK-004", "shopping.example", 4, "not_allowed"),
      flag("Aditya Rao", "P004-TSK-019", null, 600, "stopped"),
    ],
  },
};
export const noSummary: Summary = {
  ...demoSummary,
  quiet: true,
  teams: [],
  worked: 0,
  average: null,
  productive: null,
  late: 0,
  noted: 0,
  rows: [],
  late_or_missing: [],
};
/** What the prototype's day doesn't have: every other status, long names, and more people than fit. */
const odd: Status[] = ["worked", "private", "missing", "no_device"];
export const oddSummary: Summary = {
  ...demoSummary,
  manages_no_team: true,
  people: 120,
  noted: 31,
  flags: null,
  rows: rows.slice(0, 6).map((row, place) => ({
    ...row,
    name: place ? row.name : "Venkata Subramanian Ramachandran Krishnamoorthy",
    status: odd[place] ?? row.status,
    ...(place > 0 && place < 4 && { day: null, marks: null }),
  })),
};

const places = [
  ["Head Office", "Kochi"],
  ["Port Office", "Kochi port"],
  ["Warehouse", "Aluva"],
  ["Mumbai Branch", "Mumbai"],
] as const;
type Now = [string, string, number, string, Listed["now"], string | null, number | null];
const now = taken.now as Now[];

export const demoWorkingNow: Board = {
  people: now.length,
  by_place: false,
  working: now.filter(([, , , , state]) => state === "working").length,
  idle: now.filter(([, , , , state]) => state === "idle").length,
  started: true,
  choices: [],
  places: places.map(([name, city], place) => {
    const people = now.filter((one) => one[2] === place);
    return {
      id: name,
      name,
      city,
      total: people.length,
      working: people.filter((one) => one[4] === "working").length,
      people: people.map(([number, name, , area, state, since, minutes]) => ({
        number,
        name,
        area,
        state,
        time_zone: zone,
        day: today,
        since: since && moment(since, today),
        worked: minutes,
      })),
    };
  }),
};
export const nobodyNow: Board = { ...demoWorkingNow, working: 0, idle: 0, started: false, places: [] };
/** More than 5,000 people. */
export const crowdNow: Board = {
  ...demoWorkingNow,
  people: 5210,
  by_place: true,
  choices: places.map(([name]) => ({ id: name, name })),
  places: [{ ...demoWorkingNow.places[0]!, total: 3120 }],
};

const areas = ["Management", "Sales", "Purchase", "Accounts", "Marketing", "Front Desk"];
const devicesOf = (area: string) => demoDeviceList.places[0]!.devices.filter((device) => device.area === area);
export const demoPlace: Place = {
  id: "ho",
  name: "Head Office",
  city: "Kochi",
  address: "4th Floor, Seaview Chambers, MG Road, Kochi 682011 (sample)",
  time_zone: zone,
  area: null,
  found: demoDeviceList.places[0]!.count,
  areas: areas.map((name) => ({ id: name, name, count: devicesOf(name).length, devices: devicesOf(name) })),
};
export const demoArea: Place = {
  ...demoPlace,
  area: "Sales",
  found: devicesOf("Sales").length,
  areas: demoPlace.areas.filter(({ name }) => name === "Sales"),
};
export const emptyPlace: Place = { ...demoPlace, found: 0 };
/** An area without devices, and devices of each kind. */
export const oddPlace: Place = {
  ...demoPlace,
  found: 70,
  areas: [
    { id: "new", name: "New area", count: 0, devices: [] },
    ...demoDeviceList.places.map(({ location, count, devices }) => ({
      id: location!,
      name: location!,
      count,
      devices,
    })),
  ],
};

/** Its locations and areas, in the prototype's order. */
export const demoPlaces: PlacesMenu = (
  [
    ["ho", "Head Office", 16, "Management 1, Sales 5, Purchase 3, Accounts 3, Marketing 2 off, Front Desk 2"],
    ["port", "Port Office", 3, "Documentation 2, Dispatch 1"],
    ["wh", "Warehouse", 6, "Stores 2, Dispatch 3 off, Quality 1"],
    ["mum", "Mumbai Branch", 5, "Sales 3 off, Accounts 1, Front Desk 1"],
  ] as const
).map(([id, name, devices, listed]) => ({
  id,
  name,
  devices,
  areas: listed.split(", ").map((one) => {
    const [, name, number, off] = /^(.+) (\d)( off)?$/.exec(one)!;
    return { id: `${id}-${name}`, name: name!, devices: Number(number), some_off: Boolean(off) };
  }),
}));

const mine = (taken.mine as ([string, string, number, number, number, number] | null)[]).map((day, place) => {
  if (!day) return null;
  const date = place ? `2026-12-${14 + place}` : today;
  const [first, last, worked, idle, pause, productive] = day;
  return { first_at: moment(first, date), last_at: moment(last, date), worked, idle, break: pause, productive };
}) satisfies (MyFigures | null)[];
export const demoMyDay: MyDay = {
  time_zone: zone,
  date: today,
  today: mine[0]!,
  week: mine.slice(1).map((figures, place) => ({ day: `2026-12-${15 + place}`, figures })),
};
export const emptyMyDay: MyDay = { ...demoMyDay, today: null };
