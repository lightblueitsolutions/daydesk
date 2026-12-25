import type { Words } from "@/modules/words/words";

export type Step = "locations" | "areas" | "teams" | "users" | "profile" | "program";

/** In the order they are done. A step without an address has no page yet. */
const steps: { step: Step; says: (words: Words) => string; href?: string }[] = [
  { step: "locations", says: ({ location }) => `Add ${location.many}`, href: "/set-locations" },
  {
    step: "areas",
    says: ({ location, area }) => `Add ${area.many} inside each ${location.one}`,
    href: "/set-locations",
  },
  { step: "teams", says: ({ team }) => `Create ${team.many}`, href: "/set-teams" },
  { step: "users", says: () => "Add users (or import)", href: "/set-users" },
  { step: "profile", says: () => "Set up the productivity profile", href: "/mon-profiles" },
  { step: "program", says: () => "Download the program and install it", href: "/mon-all-devices" },
];

/** Which steps are done. One that is about a module that the company hasn't bought isn't there. */
export type Done = Partial<Record<Step, boolean>>;
export const stepsIn = (done: Done) => steps.filter(({ step }) => step in done);

export const progressWords = (done: Done) =>
  `${stepsIn(done).filter(({ step }) => done[step]).length} of ${stepsIn(done).length} done`;
