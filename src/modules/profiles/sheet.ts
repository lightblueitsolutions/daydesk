import "server-only";

import type { Cell } from "@/lib/files/cell";
import { excelFile } from "@/lib/files/excel";
import type { Place } from "@/modules/places/data";
import type { Team } from "@/modules/teams/data";
import type { Words } from "@/modules/words/words";
import { aboutKinds, verdictWords, type DeviceChoice } from "./list";
import type { Template } from "./templates";

async function* lines(all: string[][]): AsyncGenerator<Cell[]> {
  for (const line of all) yield line.map((words) => ({ words }));
}

type Known = {
  places: Pick<Place, "name" | "areas">[];
  teams: Pick<Team, "name">[];
  devices: DeviceChoice[];
  /** The kinds of website, by name. */
  categories: string[];
};

/** The sheet that a customer fills in: empty or with a template in it, how to fill it, and the names they can use. */
export function profileSheet(words: Words, { places, teams, devices, categories }: Known, template?: Template) {
  const { location, area, team } = words;
  return excelFile([
    {
      name: "Productivity profiles",
      columns: [
        { head: "Profile", width: 26 },
        { head: "Applies to", width: 34 },
        { head: "Kind", width: 18 },
        { head: "App or website", width: 34 },
        { head: "Group", width: 16 },
      ],
      rows: lines(
        (template?.entries ?? []).map(({ kind, name, verdict }) => [
          template!.name,
          "",
          aboutKinds[kind][0],
          name,
          verdictWords[verdict],
        ]),
      ),
    },
    {
      name: "How to fill it",
      columns: [
        { head: "Column", width: 18 },
        { head: "Needed", width: 10 },
        { head: "What goes in it", width: 110 },
        { head: "Example", width: 34 },
      ],
      rows: lines([
        [
          "Profile",
          "",
          "The profile that this row goes into. One that isn't there yet is made. Write Company list for the list that is for everyone. A sheet without any profile goes there whole.",
          "Billing desk",
        ],
        [
          "Applies to",
          "",
          `Whom the profile is for: a ${location.one}, ${area.one}, ${team.one}, device or person, or Whole company. Several with ; between them. Once for each profile is enough. The sheet "Names you can use" has them.`,
          `${area.One}: Billing; DEV-004`,
        ],
        [
          "Kind",
          "",
          "App, Website, Kind of website, Name contains or Everything else. Leave it empty for an app or a website.",
          "Website",
        ],
        [
          "App or website",
          "Yes",
          "The name of the app as Windows shows it, or the address of the website. Nobody needs to have used it before. A Kind of website stands in the sheet with that name. Empty for Everything else.",
          "youtube.com",
        ],
        ["Group", "Yes", "Productive, Neutral or Unproductive.", "Unproductive"],
        [
          "",
          "",
          "A row adds or changes. Uploading never takes anything off a list, so the same sheet can be uploaded again.",
          "",
        ],
      ]),
    },
    {
      name: "Names you can use",
      columns: [
        { head: "Applies to", width: 50 },
        { head: "What it is", width: 40 },
      ],
      rows: lines([
        ["Whole company", "Everyone and every device"],
        ...places.map(({ name }) => [`${location.One}: ${name}`, location.One]),
        ...places.flatMap(({ name, areas }) => areas.map((one) => [`${area.One}: ${name} › ${one.name}`, area.One])),
        ...teams.map(({ name }) => [`${team.One}: ${name}`, team.One]),
        ...devices.map(({ number, windows_name, area: at }) => [
          `Device: ${number}`,
          ["Device", windows_name, at].filter(Boolean).join(" · "),
        ]),
        ["Person: name or User ID", "One person, as in User Master"],
      ]),
    },
    {
      name: "Kinds of website",
      columns: [{ head: "Kind of website", width: 40 }],
      rows: lines(categories.map((name) => [name])),
    },
  ]);
}
