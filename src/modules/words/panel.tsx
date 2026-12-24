"use client";

import { Fragment, useState } from "react";
import { useFormStatus } from "react-dom";
import { useModules } from "@/modules/me/modules";
import { Button } from "@/ui/button";
import { FormProblem, PageForm, SendButton, SettingRow } from "@/ui/form";
import { Panel } from "@/ui/page";
import { useSaving } from "@/ui/saving";
import { resetWords, saveWords } from "./actions";
import { pluralOf, productWords, renamable, type OwnWord, type Renamable } from "./words";

const examples: Record<Renamable, string> = {
  location: "Branch",
  area: "Counter or Department",
  team: "Group",
  project: "Job",
  task: "Activity",
};

/** One line for each word that a customer can rename: their word for one, and for several. */
export function OwnWords({ words }: { words: OwnWord[] }) {
  const [resetting, reset] = useSaving();
  const { work } = useModules();
  return (
    <Panel title="Words">
      <PageForm action={saveWords} first={{}}>
        {({ problem, fields, typed }) => (
          <>
            {renamable.map((word) => {
              const saved = words.find((one) => one.word === word);
              const one = typed?.[word] ?? saved?.singular ?? "";
              // A plural that DayDesk made shows as a suggestion, so that it follows the word.
              const own = saved && saved.plural !== pluralOf(saved.singular) ? saved.plural : "";
              const many = typed?.[`${word}-many`] ?? own;
              // The words of a module that the company doesn't have stay saved as they are.
              if (!work && (word === "project" || word === "task"))
                return (
                  <Fragment key={word}>
                    <input type="hidden" name={word} value={one} />
                    <input type="hidden" name={`${word}-many`} value={many} />
                  </Fragment>
                );
              return <WordRow key={`${word} ${one} ${many}`} {...{ word, one, many }} wrong={fields} />;
            })}
            <FormProblem>{problem}</FormProblem>
            <div className="row" style={{ marginTop: 12 }}>
              <span className="sp" />
              <Button disabled={resetting} onClick={() => reset(resetWords, "Product words restored")}>
                Reset
              </Button>
              <SendButton look="main">Save words</SendButton>
            </div>
          </>
        )}
      </PageForm>
    </Panel>
  );
}

type RowProps = { word: Renamable; one: string; many: string; wrong?: Record<string, string | undefined> };

function WordRow({ word, one, many, wrong }: RowProps) {
  const [typed, setTyped] = useState(one);
  // The answer fills the boxes again, so anything typed meanwhile would be lost.
  const { pending } = useFormStatus();
  const { One, Many } = productWords[word];
  const box = {
    className: "inp",
    type: "text",
    autoComplete: "off",
    readOnly: pending,
    style: { width: 180 },
  } as const;
  return (
    <SettingRow title={One} detail={`Product word · example: ${examples[word]}`}>
      <div className="row">
        <input
          {...box}
          name={word}
          aria-label={`Word for one ${One}`}
          aria-invalid={wrong?.[word] ? true : undefined}
          placeholder={One}
          defaultValue={one}
          onChange={(event) => setTyped(event.target.value.trim())}
        />
        <input
          {...box}
          name={`${word}-many`}
          aria-label={`Word for several ${Many}`}
          aria-invalid={wrong?.[`${word}-many`] ? true : undefined}
          placeholder={typed ? pluralOf(typed) : Many}
          defaultValue={many}
        />
      </div>
    </SettingRow>
  );
}
