import type { Flag, FlagKind, Insights } from "@/modules/insights/insights";

/** The scores that the prototype draws. */
const scores: [number: string, name: string, title: string, score: number][] = [
  ["40129189", "Biju George", "Quality Inspector", 70],
  ["40128338", "Divya Nair", "Office Admin", 59],
  ["40129374", "Deepak Nambiar", "Dispatch Executive", 59],
  ["40128486", "Faizal Rahman", "Logistics Manager", 58],
  ["40128449", "Thomas Mathew", "Accounts Manager", 57],
  ["40128708", "Fathima Noor", "Sales Executive", 55],
  ["40128671", "Nikhil Das", "Sales Executive", 54],
  ["40128893", "Sameer Khan", "Purchase Executive", 51],
  ["40129337", "Pooja Shetty", "Front Desk Executive", 48],
  ["40129300", "Neha Bhat", "Content Executive", 47],
  ["40128597", "Meera Pillai", "Senior Sales Executive", 44],
  ["40128412", "Sneha Kurian", "Purchase Manager", 42],
  ["40128745", "Ayesha Siddiqui", "Sales Executive", 40],
  ["40128930", "Joseph Antony", "Accounts Executive", 38],
  ["40129078", "Ravi Shankar", "Documentation Executive", 38],
  ["40128523", "Priya Deshpande", "Branch Manager, Mumbai", 37],
  ["40128782", "Rohan Kulkarni", "Sales Executive", 34],
  ["40129041", "Anjali Thomas", "Documentation Executive", 28],
  ["40128634", "Karthik Iyer", "Sales Executive", 24],
  ["40129115", "Suresh Babu", "Dispatch Supervisor", 20],
  ["40129004", "Sanjay Patil", "Accounts Executive", 19],
  ["40128819", "Vishnu Prasad", "Purchase Executive", 16],
  ["40128375", "Rahul Varma", "Sales Manager", 12],
  ["40128856", "Lakshmi Menon", "Purchase Executive", 11],
  ["40129263", "Aditya Rao", "Graphic Designer", 11],
  ["40129226", "Shalini Raj", "Front Desk Executive", 10],
  ["40128967", "Reshma Krishnan", "Accounts Executive", 7],
  ["40129152", "Manoj Kumar", "Stores Assistant", 7],
];

const flag = (
  kind: FlagKind,
  day: number,
  clock: string,
  who: string,
  device: string | null,
  more: Partial<Flag>,
): Flag => ({
  id: `${kind}-${who}`,
  kind,
  day: `2026-12-${day}`,
  days: 1,
  at: `2026-12-${day}T${clock}:00+05:30`,
  who,
  number: scores.find(([, name]) => name === who)![0],
  device,
  app: null,
  zone: "Asia/Kolkata",
  detail: {},
  ...more,
});

export const demoInsights: Insights = {
  totals: { other_user: 1, steady_input: 1, other: 3 },
  flags: [
    flag("other_user", 21, "21:01", "Nikhil Das", "DEV-009", {
      detail: {
        typing: 71,
        usual_typing: 34,
        from: "2026-12-21T19:00:00+05:30",
        to: "2026-12-21T22:10:00+05:30",
        usual_from: "09:30",
        usual_to: "18:30",
      },
    }),
    flag("steady_input", 21, "14:05", "Biju George", "DEV-022", {
      app: "Notepad",
      detail: { gap: 30, minutes: 130, input: "moves", app: "Notepad" },
    }),
    flag("productivity", 21, "09:52", "Karthik Iyer", null, { detail: { points: 18 } }),
    flag("off_hours", 20, "22:31", "Joseph Antony", null, {}),
    flag("new_app", 19, "09:40", "Sameer Khan", null, { app: "movies.example" }),
  ],
  people: scores.map(([number, name, title, score]) => ({
    number,
    name,
    title,
    score,
    reasons: score > 60 ? ["steady_input"] : score > 40 ? ["productivity"] : [],
  })),
  found: scores.length,
  allowed: [],
  may_allow: true,
};

/** Two of the same kind, an app that was allowed, long names, and a reader who may not allow anything. */
export const crowdedInsights: Insights = {
  ...demoInsights,
  totals: { other_user: 1, steady_input: 2, other: 63 },
  flags: [
    ...demoInsights.flags,
    flag("steady_input", 20, "10:00", "Priya Deshpande", "DEV-006", {
      app: "Dwell Clicker for people who can't hold a mouse, Professional Edition",
      detail: {
        gap: 2.5,
        minutes: 45,
        input: "clicks",
        app: "Microsoft Excel",
        tool: "Dwell Clicker for people who can't hold a mouse, Professional Edition",
      },
    }),
  ],
  people: demoInsights.people.map((one, place) =>
    place
      ? one
      : { ...one, score: 100, reasons: ["steady_input", "other_user", "productivity", "off_hours", "new_app"] },
  ),
  found: 120,
  allowed: [
    { id: "1", name: "Auto Clicker" },
    { id: "2", name: "Click-by-itself helper with a rather long name" },
  ],
};
export const readInsights: Insights = { ...demoInsights, may_allow: false };
export const noInsights: Insights = {
  ...demoInsights,
  flags: [],
  totals: { other_user: 0, steady_input: 0, other: 0 },
};
export const allowedOnly: Insights = { ...noInsights, allowed: crowdedInsights.allowed };
