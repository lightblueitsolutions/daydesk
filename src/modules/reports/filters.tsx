"use client";

import { useRouter } from "next/navigation";
import { useRef, useState, useTransition, type FormEvent } from "react";
import { isDate } from "@/modules/activity/day";
import { useModules } from "@/modules/me/modules";
import { useTerms } from "@/modules/words/context";
import { Button } from "@/ui/button";
import { SelectField, TextField } from "@/ui/form";
import { tasksOf } from "./actions";
import { filtersOf, periodFits, reportAddress, type Filters, type ReportChoices, type ReportName } from "./reports";

type Props = {
  name: ReportName;
  /** With its days, also when nobody chose them. */
  filters: Filters & { from: string; to: string };
  choices: ReportChoices;
  today: string;
};

/** The boxes above a report. They count once "Apply filters" is pressed. */
export function ReportFilters({ name, filters, choices, today }: Props) {
  const router = useRouter();
  const { team, location, area, project, task } = useTerms();
  const [loading, start] = useTransition();
  const { work } = useModules();
  const [place, setPlace] = useState(filters.location ?? "");
  const [tasks, setTasks] = useState(choices.tasks);
  const [mistakes, setMistakes] = useState<Partial<Record<"from" | "to", string>>>({});
  const newest = useRef("");

  const everyone = (label: string, list: { id: string; name: string }[]) => [
    { value: "", label },
    ...list.map(({ id, name }) => ({ value: id, label: name })),
  ];
  // An area alone could be one of several with that name.
  const areas = choices.places
    .filter(({ id }) => !place || id === place)
    .flatMap(({ name, areas }) => areas.map((one) => ({ id: one.id, name: `${name} › ${one.name}` })));

  const chooseProject = (code: string) => {
    newest.current = code;
    setTasks([]);
    if (code)
      start(async () => {
        const found = await tasksOf(code);
        // Another one may have been chosen meanwhile.
        if (newest.current === code) setTasks(found);
      });
  };

  const apply = (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    const typed = Object.fromEntries(new FormData(event.currentTarget)) as Record<string, string>;
    const { from, to } = typed;
    const wrong = {
      ...(!isDate(from) && { from: "Choose a day." }),
      ...(!isDate(to) ? { to: "Choose a day." } : to > today && { to: "Choose a day up to today." }),
    };
    if (isDate(from) && isDate(to) && !periodFits(from, to))
      Object.assign(
        wrong,
        from > to ? { to: "Choose the first day or a later one." } : { from: "Choose a year at most." },
      );
    setMistakes(wrong);
    if (!Object.keys(wrong).length) start(() => router.push(reportAddress(name, filtersOf(typed))));
  };

  return (
    <form className="card" onSubmit={apply} noValidate>
      <div className="cb">
        <div className="grid g4">
          <SelectField
            name="person"
            label="Person"
            defaultValue={filters.person}
            options={everyone("Everyone", choices.people)}
          />
          <SelectField
            name="team"
            label={team.One}
            defaultValue={filters.team}
            options={everyone(`All ${team.many}`, choices.teams)}
          />
          <SelectField
            name="location"
            label={location.One}
            defaultValue={filters.location}
            options={everyone("All", choices.places)}
            onChange={(event) => setPlace(event.target.value)}
          />
          <SelectField
            key={`in ${place}`}
            name="area"
            label={area.One}
            defaultValue={filters.area}
            options={everyone("All", areas)}
          />
          {work && (
            <>
              <SelectField
                name="project"
                label={project.One}
                defaultValue={filters.project}
                options={everyone(
                  "All",
                  choices.projects.map(({ id, name }) => ({ id, name: `${id} ${name}` })),
                )}
                onChange={(event) => chooseProject(event.target.value)}
              />
              <SelectField
                key={`of ${tasks[0]?.id}`}
                name="task"
                label={task.One}
                defaultValue={filters.task}
                options={everyone(
                  "All",
                  tasks.map(({ id, name }) => ({ id, name: `${id} ${name}` })),
                )}
              />
            </>
          )}
          <TextField
            name="from"
            type="date"
            label="From"
            max={today}
            defaultValue={filters.from}
            mistake={mistakes.from}
          />
          <TextField name="to" type="date" label="To" max={today} defaultValue={filters.to} mistake={mistakes.to} />
        </div>
        <Button small type="submit" disabled={loading}>
          Apply filters
        </Button>
      </div>
    </form>
  );
}
