"use client";

import { useRouter } from "next/navigation";
import { useId, useOptimistic, useState, useTransition } from "react";
import { dayOf } from "@/lib/dates";
import { count } from "@/lib/formats";
import { useTerms } from "@/modules/words/context";
import { Button, ButtonLink } from "@/ui/button";
import { Popup } from "@/ui/dialog";
import { FormPopup, SelectField, TextArea, TextField } from "@/ui/form";
import { Icon } from "@/ui/icon";
import { Badge, Neutral, Tag } from "@/ui/marks";
import { PageHead, Panel } from "@/ui/page";
import { Pager } from "@/ui/pager";
import { useSaving } from "@/ui/saving";
import { Table } from "@/ui/table";
import { TabBar } from "@/ui/tabs";
import { showToast } from "@/ui/toast";
import {
  addNames,
  createProfile,
  fillFromTemplate,
  importList,
  peopleFor,
  removeName,
  removeProfile,
  renameProfile,
  saveGroup,
  savePeople,
  startList,
} from "./actions";
import { readList } from "./file";
import {
  listAddress,
  namesOnAPage,
  verdicts,
  verdictWords,
  type Candidate,
  type Entry,
  type ProfileList,
  type Verdict,
} from "./list";
import { templates } from "./templates";

const company = "company";
const unsetWords = "Not set here";
type Asking =
  "import" | "team" | "profile" | "names" | "template" | "rename" | "remove" | { profile: string; people: Candidate[] };

/** The company's list, those of teams, and the profiles for chosen people. `open` is the team or profile whose list is
 * shown. */
export function Profiles({
  list,
  open,
  page,
  timeZone,
}: {
  list: ProfileList;
  open?: string;
  page: number;
  timeZone: string;
}) {
  const router = useRouter();
  const tabs = useId();
  const { team: word } = useTerms();
  const [tab, setTab] = useOptimistic(open ?? company);
  const [, start] = useTransition();
  const [opening, startOpening] = useTransition();
  const [asking, setAsking] = useState<Asking>();
  const close = () => setAsking(undefined);
  const go = (next?: string) => router.replace(listAddress(next), { scroll: false });

  const teamName = list.lists.find(({ id }) => id === open)?.name;
  const profile = list.profiles.find(({ id }) => id === open);
  const listOf = (name: string) => `${name} ${word.one} list`;
  const profileOf = (name: string) => `${name} profile`;
  const listName = teamName ? listOf(teamName) : profile ? profileOf(profile.name) : "Company list";
  const target = open ?? null;

  const choosePeople = (id: string) =>
    startOpening(async () => {
      const answer = await peopleFor(id).catch(() => ({ problem: "Couldn't reach DayDesk. Try again." }));
      startOpening(() => ("problem" in answer ? showToast(answer.problem) : setAsking({ profile: id, ...answer })));
    });
  const empty = teamName
    ? "This list says nothing of its own yet, so the company list counts."
    : profile
      ? `This profile says nothing of its own yet, so its people follow their ${word.one} lists and the company list.`
      : "Nothing is marked yet, so every app and website counts as neutral.";
  return (
    <>
      <PageHead
        title="Productivity Profiles"
        description={`App and website groups marked productive, unproductive or neutral, for the whole company, for a ${word.one} or for chosen people. A person's own profile beats their ${word.one}'s list, and a ${word.one}'s list beats the company list. App in no group = neutral.`}
        actions={
          list.may_change && (
            <>
              <Button icon="upload" onClick={() => setAsking("import")}>
                Import
              </Button>
              <Button icon="plus" onClick={() => setAsking("profile")}>
                New profile
              </Button>
              {/* Gone once every team has its list. */}
              {(Boolean(list.teams?.length) || !list.lists.length) && (
                <Button look="main" icon="plus" onClick={() => setAsking("team")}>
                  {`New ${word.one} list`}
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
          tabs={[
            [company, "Company list"],
            ...list.lists.map(({ id, name }) => [id, listOf(name)] as const),
            ...list.profiles.map(({ id, name }) => [id, profileOf(name)] as const),
          ]}
          open={tab}
          choose={(next) =>
            start(() => {
              close();
              setTab(next);
              go(next === company ? undefined : next);
            })
          }
        />
        <div role="tabpanel" id={`${tabs}-panel`} aria-labelledby={`${tabs}-${tab}`} className="stack">
          {profile && list.people && (
            <Panel
              title={`People · ${list.people.length}`}
              actions={
                list.may_change && (
                  <>
                    <Button small disabled={opening} onClick={() => choosePeople(profile.id)}>
                      Choose people
                    </Button>
                    <Button small onClick={() => setAsking("rename")}>
                      Rename
                    </Button>
                    <Button small look="danger" onClick={() => setAsking("remove")}>
                      Remove profile
                    </Button>
                  </>
                )
              }
            >
              <p className={list.people.length ? undefined : "muted"}>
                {list.people.map(({ name }) => name).join(", ") || "Nobody has this profile yet."}
              </p>
            </Panel>
          )}
          {list.may_change && !list.listed && (
            <div className="ban info">
              <Icon name="layers" />
              <span>{empty} Start with a template, or add apps and websites yourself.</span>
            </div>
          )}
          <Panel
            title={
              teamName
                ? `${listName} · ${word.One} · ${teamName}`
                : profile
                  ? `${listName} · Chosen people`
                  : "Company list · Whole company"
            }
            flush
            actions={
              <>
                {list.updated_at && (
                  <span className="ts">
                    Updated {dayOf(list.updated_at, timeZone)}
                    {list.by && ` by ${list.by}`}
                  </span>
                )}
                {list.may_change && (
                  <>
                    <Button small onClick={() => setAsking("template")}>
                      Use a template
                    </Button>
                    <Button small icon="plus" onClick={() => setAsking("names")}>
                      Add app or website
                    </Button>
                  </>
                )}
              </>
            }
          >
            <Table
              rows={list.rows}
              rowKey={({ kind, name }) => `${open} ${kind} ${name}`}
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
                    list.may_change ? (
                      <Group list={target} entry={entry} unset={Boolean(profile) && !entry.own} />
                    ) : profile && !entry.own ? (
                      <span className="muted">{unsetWords}</span>
                    ) : (
                      <GroupMark verdict={entry.verdict} />
                    ),
                },
                ...(open
                  ? [
                      {
                        head: "Differs from company",
                        cell: ({ differs }: Entry) =>
                          differs && <Tag accent>{teamName ? `${word.One} list` : "Profile"}</Tag>,
                      },
                    ]
                  : []),
                ...(list.may_change || !open
                  ? [
                      {
                        head: "",
                        cell: (entry: Entry) => list.may_change && entry.own && <Remove list={target} entry={entry} />,
                      },
                    ]
                  : []),
              ]}
            />
            <Pager page={page} size={namesOnAPage} total={list.found} address={(other) => listAddress(open, other)} />
          </Panel>
        </div>
      </div>
      {asking === "import" && (
        <FormPopup
          title="Import a productivity list"
          note={listName}
          save={async (typed) => {
            const file = typed.get("file");
            const read = file instanceof File ? await readList(file) : { problem: "Choose a spreadsheet." };
            return "problem" in read ? { ok: false, fields: { file: read.problem } } : importList(target, read.rows);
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
      {asking === "names" && (
        <FormPopup
          title="Add app or website"
          note={listName}
          save={(typed) => addNames(target, typed)}
          saveLabel="Add"
          onClose={close}
        >
          <TextArea
            name="names"
            label="App or website, one on each line"
            hint="An app by the name that Windows shows, a website by its address."
            placeholder={"Microsoft Excel\nyoutube.com"}
            rows={4}
          />
          <SelectField
            name="verdict"
            label="Group"
            options={verdicts.map((verdict) => ({ value: verdict, label: verdictWords[verdict] }))}
          />
          <p className="note">
            Apps and websites that were used come to the end of the company list by themselves. Adding recalculates the
            data you see at once.
          </p>
        </FormPopup>
      )}
      {asking === "template" && (
        <FormPopup
          title="Use a template"
          note={listName}
          save={(typed) => fillFromTemplate(target, typed)}
          saveLabel="Add to the list"
          onClose={close}
        >
          <TemplateChoice />
          <p className="note">
            What is on the list already stays as it is. This recalculates the data you see at once.
          </p>
        </FormPopup>
      )}
      {asking === "profile" && (
        <FormPopup
          title="New profile"
          save={async (typed) => {
            const made = await createProfile(typed);
            if (made.ok) go(made.id);
            return made;
          }}
          saveLabel="Create"
          done="Profile created · now choose its people"
          onClose={close}
        >
          <TextField name="name" label="Name" maxLength={60} autoComplete="off" />
          <SelectField
            name="from"
            label="Start from"
            hint={`What a profile doesn't name follows the person's ${word.one} list and the company list.`}
            options={[
              { value: "empty", label: "Empty" },
              ...templates.map(({ id, name }) => ({ value: `template ${id}`, label: `Template: ${name}` })),
              ...list.lists.map(({ id, name }) => ({ value: `list ${id}`, label: `Copy of ${listOf(name)}` })),
              ...list.profiles.map(({ id, name }) => ({ value: `list ${id}`, label: `Copy of ${profileOf(name)}` })),
            ]}
          />
        </FormPopup>
      )}
      {asking === "team" &&
        (list.teams?.length ? (
          <FormPopup
            title={`New ${word.one} list`}
            save={(typed) => startList(String(typed.get("team")))}
            saveLabel="Create"
            done={`${word.One} list created`}
            onClose={close}
            onSaved={(typed) => {
              close();
              go(String(typed.get("team")));
            }}
          >
            <SelectField
              name="team"
              label={word.One}
              hint="Its list starts as a copy of the company list. Change only what differs."
              options={list.teams.map(({ id, name }) => ({ value: id, label: name }))}
            />
          </FormPopup>
        ) : (
          <Popup title={`New ${word.one} list`} onClose={close}>
            <div className="bb">
              <p>{`There are no ${word.many} yet. Make one first, and then give it a list here. For a list without a ${word.one}, press New profile.`}</p>
            </div>
            <div className="bf">
              <Button onClick={close}>Close</Button>
              <ButtonLink look="main" href="/set-teams">
                {`Open ${word.many}`}
              </ButtonLink>
            </div>
          </Popup>
        ))}
      {profile && asking === "rename" && (
        <FormPopup
          title="Rename profile"
          save={(typed) => renameProfile(profile.id, typed)}
          done="Saved"
          onClose={close}
        >
          <TextField name="name" label="Name" defaultValue={profile.name} maxLength={60} autoComplete="off" />
        </FormPopup>
      )}
      {profile && asking === "remove" && (
        <FormPopup
          title={`Remove ${listName}?`}
          save={async () => {
            const gone = await removeProfile(profile.id);
            if (gone.ok) go();
            return gone;
          }}
          saveLabel="Remove"
          danger
          done={`${listName} removed`}
          onClose={close}
        >
          <p>
            {list.people?.length
              ? `${count(list.people.length, "person follows", "people follow")} their ${word.one} lists and the company list again from today. `
              : ""}
            Days that are over keep their results.
          </p>
        </FormPopup>
      )}
      {profile && typeof asking === "object" && asking.profile === profile.id && (
        <FormPopup
          title="Choose people"
          note={listName}
          save={(typed) => {
            const ticked = typed.getAll("people").map(String);
            const had = asking.people.filter(({ here }) => here).map(({ id }) => id);
            return savePeople(
              profile.id,
              ticked.filter((id) => !had.includes(id)),
              had.filter((id) => !ticked.includes(id)),
            );
          }}
          done="Saved · counts from today"
          onClose={close}
        >
          <PeopleChoice people={asking.people} />
          <p className="note">
            A person has one profile at most. It counts from today, and earlier days stay as they are.
          </p>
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

/** `unset` is for a profile that doesn't name this app: whether it is productive depends on each person's team. */
function Group({ list, entry, unset }: { list: string | null; entry: Entry; unset: boolean }) {
  const [saving, save] = useSaving();
  const [shown, show] = useOptimistic<Verdict | "">(unset ? "" : entry.verdict);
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
          () => saveGroup(list, { kind: entry.kind, name: entry.name, verdict }),
          "Saved",
          () => show(verdict),
        );
      }}
    >
      {unset && (
        <option value="" disabled>
          {unsetWords}
        </option>
      )}
      {verdicts.map((verdict) => (
        <option key={verdict} value={verdict}>
          {verdictWords[verdict]}
        </option>
      ))}
    </select>
  );
}

function Remove({ list, entry }: { list: string | null; entry: Entry }) {
  const [saving, save] = useSaving();
  return (
    <Button
      small
      disabled={saving}
      aria-label={`Remove ${entry.name}`}
      onClick={() => save(() => removeName(list, entry), "Removed")}
    >
      Remove
    </Button>
  );
}

/** The templates, with what is in the one that is chosen. */
function TemplateChoice() {
  const [id, setId] = useState(templates[0]!.id);
  const { about, entries } = templates.find((template) => template.id === id)!;
  return (
    <>
      <SelectField
        name="template"
        label="Template"
        hint={about}
        options={templates.map((template) => ({ value: template.id, label: template.name }))}
        value={id}
        onChange={(event) => setId(event.target.value)}
      />
      <div className="scopebox" style={{ marginBottom: 12 }} tabIndex={0} role="group" aria-label="What is in it">
        {verdicts.map((verdict) => (
          <div key={verdict}>
            <div className="overline" style={{ margin: "6px 0 2px" }}>
              {verdictWords[verdict]}
            </div>
            <p className="small">
              {entries
                .filter((entry) => entry.verdict === verdict)
                .map(({ name }) => name)
                .join(", ")}
            </p>
          </div>
        ))}
      </div>
    </>
  );
}

/** Everyone, to tick. What the search hides stays ticked. */
function PeopleChoice({ people }: { people: Candidate[] }) {
  const [asked, setAsked] = useState("");
  const [ticked, setTicked] = useState(() => new Set(people.filter(({ here }) => here).map(({ id }) => id)));
  const wanted = asked.trim().toLowerCase();
  const shown = people.filter(({ name, user_number }) => `${name} ${user_number}`.toLowerCase().includes(wanted));
  return (
    <div className="scopebox" style={{ maxHeight: 280, marginBottom: 12 }} role="group" aria-label="People">
      <input
        className="inp"
        placeholder="Search name or User ID"
        aria-label="Search name or User ID"
        style={{ marginBottom: 6 }}
        value={asked}
        onChange={(event) => setAsked(event.target.value)}
        // Enter would send the form around it.
        onKeyDown={(event) => event.key === "Enter" && event.preventDefault()}
      />
      {[...ticked].map((id) => (
        <input key={id} type="hidden" name="people" value={id} />
      ))}
      {shown.map((person) => (
        <label key={person.id}>
          <input
            type="checkbox"
            checked={ticked.has(person.id)}
            onChange={(event) => {
              const next = new Set(ticked);
              if (event.target.checked) next.add(person.id);
              else next.delete(person.id);
              setTicked(next);
            }}
          />{" "}
          {person.name}{" "}
          <span className="subtle">
            · {person.location} › {person.area}
            {person.profile && !person.here && ` · has ${person.profile} now`}
          </span>
        </label>
      ))}
      {!shown.length && <p className="small muted">Nobody found.</p>}
      <p className="small muted" role="status" style={{ marginTop: 6 }}>
        {ticked.size} picked
      </p>
    </div>
  );
}
