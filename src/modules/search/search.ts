import { settingsFor } from "@/modules/settings/pages";

type Found<Line> = { found: number; listed: Line[] };
/** 12 at most of each kind. Nothing for a kind that isn't this person's to search. */
export type SearchResults = {
  people: Found<{ name: string; number: string; title: string | null; is_monitored: boolean }> | null;
  devices: Found<{ number: string; name: string; place: string | null; description?: string | null }> | null;
  tasks: Found<{ code: string; title: string }> | null;
};

/** How many results there are in all. */
export const countFound = ({ people, devices, tasks }: SearchResults) =>
  [people, devices, tasks].reduce((sum, kind) => sum + (kind?.found ?? 0), 0);

/** The page of a person who was found. Without one, the name is all there is to see. */
export function personAddress({ number, is_monitored }: { number: string; is_monitored: boolean }, rights: string[]) {
  if (is_monitored && rights.includes("monitoring.view")) return `/person-${number}`;
  return settingsFor(rights).some(({ pages }) => pages.some(({ href }) => href === "/set-users"))
    ? "/set-users"
    : undefined;
}
