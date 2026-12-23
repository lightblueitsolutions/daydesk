"use client";

import Link from "next/link";
import { useState, useTransition } from "react";
import { dayLabel, daysAfter } from "@/modules/activity/day";
import { DayPicker } from "@/modules/activity/day-picker";
import { useTerms } from "@/modules/words/context";
import { Button } from "@/ui/button";
import { FormPopup, SelectField } from "@/ui/form";
import { Icon } from "@/ui/icon";
import { Panel } from "@/ui/page";
import { Pager } from "@/ui/pager";
import { useSaving } from "@/ui/saving";
import { EmptyState } from "@/ui/states";
import { showToast } from "@/ui/toast";
import { appWords, peopleAtOnce, periodWords, type UntaggedLine, type UntaggedPage } from "./reconcile";
import { getTasksToTag, tagTime } from "./reconcile-actions";
import { WorkHead } from "./timer-parts";
import type { TaskName } from "./work";

type Look = { day: string; today: string; page: number };

export function UntaggedHead({ look }: { look?: Look }) {
  const { task } = useTerms();
  return (
    <WorkHead
      title="Untagged time"
      description={`Worked time with no ${task.one} timer. DayDesk suggests the ${task.one} it most likely belongs to; confirm in one click.`}
      actions={look && <DayPicker day={look.day} today={look.today} />}
    />
  );
}

export function Untagged({ look, list, timeZone }: { look: Look; list: UntaggedPage; timeZone: string }) {
  const { day, today, page } = look;
  const { task } = useTerms();
  const pages = list.found > peopleAtOnce;
  if (!list.lines.length && !pages)
    return <EmptyState text={`No untagged time. Every worked minute has a ${task.one}.`} />;
  return (
    <Panel title={day === daysAfter(today, -1) ? "Yesterday" : dayLabel(day, today)} flush>
      {list.lines.map((line) => (
        <Line key={`${line.person_id} ${line.from}`} line={line} timeZone={timeZone} />
      ))}
      {!list.lines.length && <div className="empty">Nobody on this page has untagged time.</div>}
      <Pager
        page={page}
        size={peopleAtOnce}
        total={list.found}
        address={(other) => `/work-untagged?day=${day}&page=${other}`}
      />
    </Panel>
  );
}

function Line({ line, timeZone }: { line: UntaggedLine; timeZone: string }) {
  const { task } = useTerms();
  const [saving, save] = useSaving();
  const [loading, load] = useTransition();
  const [picked, setPicked] = useState<TaskName[]>();
  const { guess } = line;
  const about = `${periodWords(line, timeZone)}, ${line.who}`;
  const pick = () =>
    load(async () => {
      const problem = `Couldn't load the ${task.many}. Try again.`;
      const answer = await getTasksToTag(line.person_id).catch(() => ({ problem }));
      if ("problem" in answer) showToast(answer.problem);
      else if (answer.length) load(() => setPicked(answer));
      else showToast(`${line.is_mine ? "You have" : `${line.who} has`} no ${task.many} to pick from.`);
    });
  return (
    <div className="li">
      <span className="ic accent">
        <Icon name="sparkle" size={14} />
      </span>
      <div className="bd">
        <b>{`${periodWords(line, timeZone)} · ${line.who}`}</b>
        <p>
          {line.apps && line.apps.length > 0 && `${appWords(line.apps)} · `}
          {guess ? (
            <>
              suggested:{" "}
              <Link className="mono" href={`/task-${guess.code}`}>
                {guess.code}
              </Link>{" "}
              {guess.title}
            </>
          ) : (
            "no suggestion"
          )}
        </p>
      </div>
      {line.may_confirm && (
        <span className="row nw">
          {guess && (
            <Button
              small
              look="main"
              aria-label={`Confirm: ${about}`}
              disabled={saving}
              onClick={() => save(() => tagTime(line, guess.id), `Added to ${guess.code}`)}
            >
              Confirm
            </Button>
          )}
          <Button
            small
            aria-label={`${guess ? "Pick another" : `Pick a ${task.one}`}: ${about}`}
            disabled={saving || loading}
            onClick={pick}
          >
            {guess ? "Pick another" : `Pick a ${task.one}`}
          </Button>
        </span>
      )}
      {picked && (
        <FormPopup
          title={`Pick a ${task.one}`}
          note={about}
          save={(typed) => tagTime(line, String(typed.get("task")))}
          done="Time tagged"
          onClose={() => setPicked(undefined)}
        >
          <SelectField
            name="task"
            label={task.One}
            options={picked.map(({ id, code, title }) => ({ value: id, label: `${code} ${title}` }))}
          />
        </FormPopup>
      )}
    </div>
  );
}
