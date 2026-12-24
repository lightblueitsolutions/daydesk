import {
  typingSpeed,
  type Figures,
  type Listed,
  type People,
  type PersonDay,
  type Slot,
  type Typed,
} from "@/modules/activity/day";
import { periodOf } from "@/modules/activity/period";
import listed from "./activity.json";

/** Monday 21 December 2026 as the prototype works it out for its own people. */
export const demoDay = { day: "2026-12-21", today: "2026-12-22" };

type Numbers = [string, string, number, number, number, number, number, number, number, number, number, number];
type Row = [string, string, string, Listed["mode"], boolean, string, string, Listed["now"], Numbers | null];

const moment = (time: string) => `${demoDay.day}T${time}:00+05:30`;

function figures(of: Numbers | null): Figures | null {
  if (!of) return null;
  const [first, last, worked, idle, pause, inPrivate, productive, unproductive, keys, speed, mouse, rate] = of;
  return {
    state: "complete",
    first_at: moment(first),
    last_at: moment(last),
    worked,
    idle,
    idle_discarded: false,
    break: pause,
    private: inPrivate,
    productive,
    unproductive,
    keys,
    typing_keys: speed * 5 * 100,
    typing: 100,
    clicks: rate * mouse,
    mouse,
    extra: 0,
    late: null,
    shift_from: null,
    shift_to: null,
  };
}

export const demoPeople: People = {
  hidden: listed.hidden,
  monitored: listed.people.length,
  found: listed.people.length,
  people: (listed.people as Row[]).map(([number, name, title, mode, own_mode, location, area, now, day]) => ({
    number,
    name,
    title,
    mode,
    own_mode,
    location,
    area,
    devices: 1,
    day: figures(day),
    now,
  })),
};

const typed = demoPeople.people.map(({ number, name, title }, place) => {
  const [speed, rate, mouse, keys] = listed.week[place]!;
  const input = { keys: keys!, typing_keys: speed! * 5 * 100, typing: 100, clicks: rate! * mouse!, mouse: mouse! };
  return { number, name, title, input };
});

/** The 7 days before the prototype's today. */
export const demoTyped = {
  found: typed.length,
  any: true,
  people: typed,
  fastest: typed
    .map(({ number, name, input }) => ({ number, name, short: name.split(" ")[0]!, ...input }))
    .sort((one, other) => typingSpeed(other)! - typingSpeed(one)!)
    .slice(0, 12),
} satisfies Typed;
/** Only the mouse was used. */
export const onlyClicked: Typed = {
  ...demoTyped,
  people: typed.map((person) => ({ ...person, input: { ...person.input, typing: 4 } })),
  fastest: [],
};
export const nothingTyped: Typed = { found: 0, any: false, people: [], fastest: [] };
export const demoPeriod = periodOf("7", demoDay.today);

const kinds: Record<string, Slot["kind"]> = {
  p: "productive",
  n: "neutral",
  u: "unproductive",
  i: "idle",
  b: "break",
  x: "private",
};

export function demoPersonDay(number: string): PersonDay {
  const { from, slots, hours, apps, device, week, teams } = listed.days.find((day) => day.number === number)!;
  const [deviceNumber, windowsName, lastSeen] = device as [string, string, string];
  return {
    ...demoPeople.people.find((person) => person.number === number)!,
    teams,
    time_zone: "Asia/Kolkata",
    begins: 120,
    from_at: `${demoDay.day}T02:00:00+05:30`,
    to_at: new Date(Date.parse(`${demoDay.day}T02:00:00+05:30`) + 86_400_000).toISOString(),
    private_limit: 60,
    slots: [...slots].map((mark, place) => ({ minute: from + place * 10, kind: kinds[mark]!, device: deviceNumber })),
    hours: hours.map(([hour, keys, clicks]) => ({ hour: hour!, keys: keys!, clicks: clicks! })),
    apps: (apps as [string, boolean, PersonDay["apps"][number]["verdict"], string, number][]).map(
      ([name, site, verdict, detail, minutes]) => ({ name, site, verdict, detail, seconds: minutes * 60 }),
    ),
    more_apps: null,
    // The prototype's alerts about one of its people.
    alerts:
      number === "40128634"
        ? [
            { at: `${demoDay.day}T04:22:00Z`, type: "late_login", rule: null },
            { at: `${demoDay.day}T09:01:00Z`, type: "unproductive_apps", rule: null },
          ]
        : [],
    answers: [],
    devices: [
      {
        number: deviceNumber,
        windows_name: windowsName,
        device_use: "personal",
        ownership: "company",
        seat_state: "ok",
        last_seen_at: lastSeen,
      },
    ],
    week: (week as [string, number | null, number | null][]).map(([day, worked, productive]) => ({
      day,
      worked,
      productive,
    })),
  };
}
