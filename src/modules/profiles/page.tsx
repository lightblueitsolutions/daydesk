"use client";

import { useRouter } from "next/navigation";
import { useId, useOptimistic, useState, useTransition } from "react";
import { dayOf } from "@/lib/dates";
import { useTerms } from "@/modules/words/context";
import { Button } from "@/ui/button";
import { FormPopup, SelectField, TextField } from "@/ui/form";
import { Icon } from "@/ui/icon";
import { Badge, Neutral, Tag } from "@/ui/marks";
import { PageHead, Panel } from "@/ui/page";
import { Pager } from "@/ui/pager";
import { useSaving } from "@/ui/saving";
import { Table } from "@/ui/table";
import { TabBar } from "@/ui/tabs";
import { importList, saveGroup, startList } from "./actions";
import { readList } from "./file";
import { listAddress, namesOnAPage, verdicts, verdictWords, type Entry, type ProfileList, type Verdict } from "./list";

const company = "company";

/** The company's list and those of teams. `team` is the one that is open. */
export function Profiles({
  list,
  team,
  page,
  timeZone,
}: {
  list: ProfileList;
  team?: string;
  page: number;
  timeZone: string;
}) {
  const router = useRouter();
  const tabs = useId();
  const words = useTerms();
  const [open, setOpen] = useOptimistic(team ?? company);
  const [, start] = useTransition();
  const [popup, setPopup] = useState<"import" | "new">();
  const close = () => setPopup(undefined);
  const teamName = list.lists.find(({ id }) => id === team)?.name;
  const listName = (name: string) => `${name} ${words.team.one} list`;
  return (
    <>
      <PageHead
        title="Productivity Profiles"
        description={`App and website groups marked productive, unproductive or neutral, for the whole company or for a ${words.team.one}. A ${words.team.one}'s list beats the company list for that ${words.team.one}'s people. App in no group = neutral.`}
        actions={
          list.may_change && (
            <>
              <Button icon="upload" onClick={() => setPopup("import")}>
                Import
              </Button>
              {Boolean(list.teams?.length) && (
                <Button look="main" icon="plus" onClick={() => setPopup("new")}>
                  {`New ${words.team.one} list`}
                </Button>
              )}
            </>
          )
        }
      />
      <div className="stack">
        <TabBar
          id={tabs}
          label="Lists"
          tabs={[[company, "Company list"], ...list.lists.map(({ id, name }) => [id, listName(name)] as const)]}
          open={open}
          choose={(next) =>
            start(() => {
              setOpen(next);
              router.replace(listAddress(next === company ? undefined : next), { scroll: false });
            })
          }
        />
        <div role="tabpanel" id={`${tabs}-panel`} aria-labelledby={`${tabs}-${open}`}>
          <Panel
            title={
              teamName ? `${listName(teamName)} · ${words.team.One} · ${teamName}` : "Company list · Whole company"
            }
            flush
            actions={
              list.updated_at && (
                <span className="ts">
                  Updated {dayOf(list.updated_at, timeZone)}
                  {list.by && ` by ${list.by}`}
                </span>
              )
            }
          >
            <Table
              rows={list.rows}
              rowKey={({ kind, name }) => `${team} ${kind} ${name}`}
              empty="No profile yet."
              columns={[
                {
                  head: "App or website",
                  cell: ({ kind, name }) => (
                    // One part, so that a phone keeps the icon beside the name.
                    <span>
                      <Icon name={kind === "site" ? "globe" : "window"} size={14} /> {name}
                    </span>
                  ),
                },
                { head: "Kind", cell: ({ kind }) => (kind === "site" ? "Website" : "App") },
                {
                  head: "Group",
                  cell: (entry) =>
                    list.may_change ? <Group team={team} entry={entry} /> : <GroupMark verdict={entry.verdict} />,
                },
                ...(teamName
                  ? [
                      {
                        head: "Differs from company",
                        cell: ({ differs }: Entry) => differs && <Tag accent>{`${words.team.One} list`}</Tag>,
                      },
                    ]
                  : []),
              ]}
            />
            <Pager page={page} size={namesOnAPage} total={list.found} address={(other) => listAddress(team, other)} />
          </Panel>
        </div>
      </div>
      {popup === "import" && (
        <FormPopup
          title="Import a productivity list"
          note={teamName ? listName(teamName) : "Company list"}
          save={async (typed) => {
            const file = typed.get("file");
            const read = file instanceof File ? await readList(file) : { problem: "Choose a spreadsheet." };
            return "problem" in read
              ? { ok: false, fields: { file: read.problem } }
              : importList(team ?? null, read.rows);
          }}
          saveLabel="Import"
          onClose={close}
        >
          <TextField
            type="file"
            name="file"
            label="Spreadsheet (.xlsx or .csv)"
            hint="Columns: app or website, group (productive, neutral, unproductive)."
            accept=".xlsx,.csv"
            style={{ padding: 4 }}
          />
          <p className="note">Import recalculates the data you see at once.</p>
        </FormPopup>
      )}
      {popup === "new" && (
        <FormPopup
          title={`New ${words.team.one} list`}
          save={(typed) => startList(String(typed.get("team")))}
          saveLabel="Create"
          done={`${words.team.One} list created`}
          onClose={close}
          onSaved={(typed) => {
            close();
            router.replace(listAddress(String(typed.get("team"))), { scroll: false });
          }}
        >
          <SelectField
            name="team"
            label={words.team.One}
            hint="Its list starts as a copy of the company list. Change only what differs."
            options={list.teams!.map(({ id, name }) => ({ value: id, label: name }))}
          />
        </FormPopup>
      )}
    </>
  );
}

function GroupMark({ verdict }: { verdict: Verdict }) {
  const words = verdictWords[verdict];
  if (verdict === "neutral") return <Neutral>{words}</Neutral>;
  return <Badge kind={verdict === "productive" ? "success" : "danger"}>{words}</Badge>;
}

function Group({ team, entry }: { team?: string; entry: Entry }) {
  const [saving, save] = useSaving();
  const [shown, show] = useOptimistic(entry.verdict);
  return (
    <select
      className="inp"
      style={{ width: 150, height: 26 }}
      aria-label={`Group for ${entry.name}`}
      value={shown}
      disabled={saving}
      onChange={(event) => {
        const verdict = event.target.value as Verdict;
        save(
          () => saveGroup(team ?? null, { kind: entry.kind, name: entry.name, verdict }),
          "Saved",
          () => show(verdict),
        );
      }}
    >
      {verdicts.map((verdict) => (
        <option key={verdict} value={verdict}>
          {verdictWords[verdict]}
        </option>
      ))}
    </select>
  );
}
