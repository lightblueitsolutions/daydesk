"use client";

import Link from "next/link";
import { unstable_rethrow, useRouter } from "next/navigation";
import { useDeferredValue, useId, useMemo, useState, useTransition, type ReactNode } from "react";
import { dayOf } from "@/lib/dates";
import { ruleAddress, ruleWithProfile } from "@/modules/rules/rules";
import { ScopePicker, type ScopeChoices } from "@/modules/scope/picker";
import { itemsToSend, type ScopeItem, type ScopePreview } from "@/modules/scope/scope";
import { useTerms } from "@/modules/words/context";
import { Block, CantSave, Warning } from "@/ui/blocks";
import { Button, ButtonLink } from "@/ui/button";
import { Chips } from "@/ui/chips";
import { FormPopup, SelectField, TextField, type SaveResult } from "@/ui/form";
import { Icon } from "@/ui/icon";
import { Facts, PageHead } from "@/ui/page";
import { Pager } from "@/ui/pager";
import { Table } from "@/ui/table";
import { showToast } from "@/ui/toast";
import { previewCovers, readEntries, removeProfile, saveProfile } from "./actions";
import {
  changesOf,
  countsOf,
  draftOf,
  keyOf,
  putOn,
  regroup,
  restOf,
  startFrom,
  whyNot,
  withRest,
  type DraftEntry,
} from "./draft";
import { readList } from "./file";
import { GroupMark } from "./group-mark";
import {
  aboutKinds,
  appsAndSites,
  listName,
  namesOnAPage,
  orderWords,
  profileSentence,
  profilesPage,
  verdicts,
  verdictWords,
  type Entry,
  type EntryKind,
  type ProfilePage,
  type Since,
  type Verdict,
} from "./list";
import { SinceChoice } from "./since";
import { templates } from "./templates";

const ruleStates = { active: "On", off: "Switched off", expired: "Expired" };

type Props = {
  page: ProfilePage;
  choices: ScopeChoices;
  /** The other lists, to copy from. */
  others: { id: string | null; name: string | null }[];
  timeZone: string;
  /** Whether the reader sees rules, and may make one. */
  rules: "none" | "see" | "make";
};

/** One profile in four blocks, with what it says beside them (S82). The company's own list has no name and is for
 * everyone, so it has two. */
export function ProfileEditor({ page, choices, others, timeZone, rules }: Props) {
  const { may_change, categories } = page;
  const saved = page.profile;
  const isCompany = saved?.id === null;
  const words = useTerms();
  const router = useRouter();
  const nameBox = useId();
  const [name, setName] = useState(saved?.name ?? "");
  const [draft, setDraft] = useState<DraftEntry[]>(saved?.entries ?? []);
  const [template, setTemplate] = useState("");
  const [scope, setScope] = useState<ScopeItem[]>(saved?.scope ?? []);
  const [since, setSince] = useState<Since>("today");
  const [covers, setCovers] = useState<ScopePreview>();
  const [waiting, setWaiting] = useState(false);
  const [typing, setTyping] = useState("");
  const [problems, setProblems] = useState<string[]>();
  const [removing, setRemoving] = useState(false);
  const [saving, start] = useTransition();

  const changes = useMemo(() => changesOf(saved?.entries ?? [], draft), [saved, draft]);
  const isMoved = JSON.stringify(itemsToSend(scope)) !== JSON.stringify(itemsToSend(saved?.scope ?? []));
  const counts = countsOf(draft);
  const rest = restOf(draft);
  const title = saved ? listName(saved.name) : "New profile";

  const leave = (work: () => Promise<SaveResult>) =>
    start(async () => {
      const result = await work().catch((error): SaveResult => {
        unstable_rethrow(error);
        return { ok: false, problem: "Couldn't save. Try again." };
      });
      if (!result.ok) return start(() => setProblems([result.problem ?? "Couldn't save. Try again."]));
      router.push(profilesPage);
      showToast(result.done ?? "Saved");
    });
  const save = () => {
    const found = [
      !isCompany && name.trim().length < 2 && "Give the profile a name (block 1).",
      typing.trim() !== "" && "Something is typed and not added yet. Press Add, or empty the box.",
      waiting && "Someone is ticked and not added yet. Press Add to Include or Cancel.",
      changes.length > 5000 && "5,000 changes is the most at a time.",
      scope.length > 500 && "500 picks under who it applies to is the most. Take fewer, wider ones.",
    ].filter((problem) => typeof problem === "string");
    if (found.length) return setProblems(found);
    leave(() =>
      saveProfile(
        saved ? (saved.id ?? "company") : "new",
        // Only what changed, so that nobody undoes what someone else did meanwhile.
        { ...(name.trim() !== (saved?.name ?? "") && { name }), ...(isMoved && { scope }), changes },
        since,
      ),
    );
  };

  let number = 0;
  return (
    <>
      <PageHead
        back={{ href: profilesPage, label: "Productivity Profiles" }}
        title={title}
        description={
          !may_change
            ? "You can view this list. Only roles with edit rights on Productivity Profiles can change it."
            : isCompany
              ? "This list is for everyone. It counts wherever no closer profile names an app."
              : "Say what is in it, who it is for and from when it counts. Nothing changes before you save."
        }
      />
      <div className="rgrid">
        <fieldset className="stack rform" disabled={saving}>
          {!isCompany && (
            <Block number={++number} title={saved ? "Name" : "Name and start"}>
              <div className="fld">
                <label htmlFor={nameBox}>Profile name</label>
                <input
                  className="inp"
                  id={nameBox}
                  value={name}
                  disabled={!may_change}
                  maxLength={60}
                  autoComplete="off"
                  placeholder="For example: Billing desk"
                  onChange={(event) => setName(event.target.value)}
                />
              </div>
              {!saved && (
                <>
                  <div className="overline" style={{ margin: "0 0 6px" }}>
                    Start from
                  </div>
                  <div className="tgrid">
                    {[
                      { id: "", name: "Empty", about: "Fill it yourself, by hand or with a sheet.", entries: [] },
                      ...templates,
                    ].map((one) => (
                      <button
                        key={one.id}
                        type="button"
                        className={template === one.id ? "tcard on" : "tcard"}
                        aria-pressed={template === one.id}
                        onClick={() => {
                          if (template === one.id) return;
                          setTemplate(one.id);
                          setDraft((now) => startFrom(now, one.entries));
                        }}
                      >
                        <Icon name={one.id ? "layers" : "plus"} size={16} />
                        <b>{one.name}</b>
                        <small>
                          {one.about}
                          {one.entries.length > 0 && ` ${one.entries.length} entries.`}
                        </small>
                      </button>
                    ))}
                  </div>
                </>
              )}
            </Block>
          )}
          <Block number={++number} title="What is in it" about="A name counts from the first time someone uses it">
            <Contents
              draft={draft}
              setDraft={setDraft}
              saved={saved?.entries ?? []}
              isCompany={isCompany}
              others={others}
              categories={categories.map((category) => category.name)}
              readOnly={!may_change}
              typing={typing}
              setTyping={setTyping}
            />
          </Block>
          {!isCompany && (
            <Block
              number={++number}
              title="Who it applies to"
              about="People, and devices whoever sits at them, such as a shared billing PC"
            >
              <ScopePicker
                name="scope"
                start={scope}
                choices={choices}
                readOnly={!may_change}
                counted={may_change}
                preview={previewCovers}
                onCounted={setCovers}
                onChange={setScope}
                onWaiting={setWaiting}
              />
              <p className="small muted" style={{ marginTop: 8 }}>
                {`When several profiles name the same app, the closest decides: ${orderWords(words)}. A ${words.team.one} never covers a shared device, because nobody is signed in there. Pick the device, its ${words.area.one} or its ${words.location.one} for that.`}
              </p>
            </Block>
          )}
          {may_change && (
            <Block number={++number} title="From when it counts">
              <SinceChoice chosen={since} choose={setSince} />
            </Block>
          )}
          {saved && rules !== "none" && (
            <Block
              number={++number}
              title="Rules that use it"
              about="A rule tells someone, warns or takes a screenshot when an app counts as unproductive here, or isn't on it"
            >
              {page.rules?.length ? (
                <div style={{ marginBottom: 10 }}>
                  {page.rules.map((rule) => (
                    <div className="li" key={rule.number}>
                      <span className="ic">
                        <Icon name="shield" size={14} />
                      </span>
                      <div className="bd">
                        <b>
                          <Link className="cover" href={ruleAddress(rule.number)}>
                            {rule.name}
                          </Link>
                        </b>
                        <p>{ruleStates[rule.state]}</p>
                      </div>
                    </div>
                  ))}
                </div>
              ) : (
                <p className="small muted" style={{ marginBottom: 10 }}>
                  No rule names this {isCompany ? "list" : "profile"} yet. Rules for &quot;whichever applies to
                  them&quot; look at it too.
                </p>
              )}
              {rules === "make" && (
                <ButtonLink icon="plus" href={ruleWithProfile(saved.id)}>
                  New rule with it
                </ButtonLink>
              )}
            </Block>
          )}
        </fieldset>
        <aside id="rsum">
          <div className="card rsum">
            <div className="ch">
              <h2 className="card-title">This {isCompany ? "list" : "profile"} says</h2>
            </div>
            <div className="cb">
              <p className="rsent" style={{ overflowWrap: "anywhere" }}>
                {profileSentence({ isCompany, scope, counts, rest, since }, words)}
              </p>
              <Facts
                small
                style={{ marginTop: 12 }}
                facts={[
                  ...verdicts.map(
                    (verdict) => [verdictWords[verdict], `${counts[verdict]}`, true] as [string, string, true],
                  ),
                  ["Everything else", rest ? verdictWords[rest] : isCompany ? "Neutral" : "Asks the next list"],
                  ...(may_change
                    ? [
                        ["Not saved yet", changes.length ? `${changes.length}` : "Nothing", true] as [
                          string,
                          string,
                          true,
                        ],
                      ]
                    : []),
                  ...(saved
                    ? [
                        [
                          "Updated",
                          saved.updated_at &&
                            [dayOf(saved.updated_at, timeZone), saved.by && `by ${saved.by}`].filter(Boolean).join(" "),
                        ] as [string, string],
                      ]
                    : []),
                ]}
              />
              {may_change &&
                warningsOf({ isCompany, scope, covers, entries: draft.length, since }).map((text) => (
                  <Warning key={text}>{text}</Warning>
                ))}
            </div>
            <div
              className="bf"
              style={{ display: "flex", gap: 8, padding: "12px 16px", borderTop: "1px solid var(--line)" }}
            >
              <ButtonLink href={profilesPage}>{may_change ? "Cancel" : "Back"}</ButtonLink>
              {saved && !isCompany && may_change && (
                <Button look="quiet" disabled={saving} onClick={() => setRemoving(true)}>
                  Remove
                </Button>
              )}
              <span className="sp" />
              {may_change && (
                <Button look="main" disabled={saving} onClick={save}>
                  {saving ? "Saving…" : saved ? "Save" : "Create profile"}
                </Button>
              )}
            </div>
          </div>
        </aside>
      </div>
      {removing && saved?.id && <Remove id={saved.id} name={title} onClose={() => setRemoving(false)} />}
      {problems && <CantSave problems={problems} onClose={() => setProblems(undefined)} />}
    </>
  );
}

function warningsOf(profile: {
  isCompany: boolean;
  scope: ScopeItem[];
  covers?: ScopePreview;
  entries: number;
  since: Since;
}) {
  const { isCompany, scope, covers, entries, since } = profile;
  const included = scope.filter(({ side }) => side === "include");
  return [
    !entries && "Nothing is in it yet, so it changes nothing.",
    !isCompany && !included.length && "It applies to nobody yet, so it doesn't count anywhere.",
    included.length > 0 &&
      covers &&
      !covers.people.length &&
      !covers.devices &&
      "Nobody and no device matches what you picked.",
    since !== "today" &&
      "Reports that people have already seen can change. What was printed or sent by email stays as it was.",
  ].filter((text) => typeof text === "string");
}

function Remove({ id, name, onClose }: { id: string; name: string; onClose: () => void }) {
  const router = useRouter();
  const [since, setSince] = useState<Since>("today");
  return (
    <FormPopup
      title={`Remove ${name}?`}
      save={async () => {
        const gone = await removeProfile(id, since);
        if (gone.ok) router.push(profilesPage);
        return gone;
      }}
      saveLabel="Remove"
      danger
      onClose={onClose}
    >
      <p style={{ marginBottom: 12 }}>Its people and devices follow the other lists again.</p>
      <SinceChoice chosen={since} choose={setSince} />
    </FormPopup>
  );
}

type Shown = "all" | Verdict;
const adding = { any: "App or website", category: "Kind of website", word: "Name contains" } as const;
type Adding = keyof typeof adding;

/** The entries, and the ways to put more there: by hand, from a template, from another list or from a sheet. */
function Contents(props: {
  draft: DraftEntry[];
  setDraft: (change: (now: DraftEntry[]) => DraftEntry[]) => void;
  saved: Entry[];
  isCompany: boolean;
  others: Props["others"];
  categories: string[];
  readOnly: boolean;
  typing: string;
  setTyping: (typed: string) => void;
}) {
  const { draft, setDraft, readOnly, typing, setTyping, others, categories } = props;
  const words = useTerms();
  const ids = useId();
  const [what, setWhat] = useState<Adding>("any");
  const [verdict, setVerdict] = useState<Verdict>("productive");
  const [shown, show] = useState<Shown>("all");
  const [find, setFind] = useState("");
  const [page, turn] = useState(1);
  const [asking, setAsking] = useState<"template" | "copy" | "sheet">();
  const [problem, setProblem] = useState<string>();
  const close = () => setAsking(undefined);
  const wanted = useDeferredValue(find).trim().toLowerCase();

  const was = useMemo(() => new Map(props.saved.map((entry) => [keyOf(entry), entry])), [props.saved]);
  const named = draft.filter(({ kind }) => kind !== "rest");
  const counts = countsOf(draft);
  const found = named.filter(
    (entry) => (shown === "all" || entry.verdict === shown) && entry.name.toLowerCase().includes(wanted),
  );
  // Taking off the last one of a page leads to the page before.
  const open = Math.min(page, Math.max(1, Math.ceil(found.length / namesOnAPage)));

  const add = () => {
    const kind: EntryKind | null = what === "any" ? null : what;
    const names = (what === "any" ? typing.split("\n") : [typing]).map((name) => name.trim()).filter(Boolean);
    if (!names.length) return setProblem(what === "category" ? "Choose a kind of website." : "Type a name first.");
    for (const name of names) {
      const why = whyNot(kind, name, categories);
      if (why) return setProblem(`${inShort(name)} ${why}.`);
    }
    setProblem(undefined);
    setDraft((now) =>
      putOn(
        now,
        names.map((name) => draftOf(kind, name, verdict)),
      ),
    );
    setTyping("");
    show("all");
    turn(1);
  };
  const put = (entries: DraftEntry[], onlyNew: boolean): SaveResult => {
    const next = putOn(draft, entries, onlyNew);
    const more = next.length - draft.length;
    setDraft((now) => putOn(now, entries, onlyNew));
    turn(1);
    return { ok: true, done: more ? `${appsAndSites(more)} added, not saved yet` : "Everything in it is here already" };
  };
  const change = (entry: DraftEntry, next: DraftEntry | null) =>
    setDraft((now) =>
      next
        ? now.map((one) => (keyOf(one) === keyOf(entry) ? next : one))
        : now.filter((one) => keyOf(one) !== keyOf(entry)),
    );

  return (
    <>
      {!readOnly && (
        <>
          <div className="row" style={{ gap: 12, alignItems: "flex-start" }}>
            <div className="fld" style={{ width: 150, maxWidth: "100%" }}>
              <label htmlFor={`${ids}-what`}>Add</label>
              <select
                className="inp"
                id={`${ids}-what`}
                value={what}
                onChange={(event) => {
                  setWhat(event.target.value as Adding);
                  setTyping("");
                  setProblem(undefined);
                }}
              >
                {Object.entries(adding).map(([value, label]) => (
                  <option key={value} value={value}>
                    {label}
                  </option>
                ))}
              </select>
            </div>
            <div className="fld" style={{ flex: 1, minWidth: 160 }}>
              <label htmlFor={`${ids}-name`}>
                {what === "any"
                  ? "App or website, one on each line"
                  : what === "category"
                    ? "Which kind"
                    : "A part of the name"}
              </label>
              {what === "any" ? (
                <textarea
                  className="inp"
                  id={`${ids}-name`}
                  rows={2}
                  value={typing}
                  placeholder={"TallyPrime\nyoutube.com"}
                  onChange={(event) => setTyping(event.target.value)}
                />
              ) : what === "category" ? (
                <select
                  className="inp"
                  id={`${ids}-name`}
                  value={typing}
                  onChange={(event) => setTyping(event.target.value)}
                >
                  <option value="">Choose one</option>
                  {categories.map((category) => (
                    <option key={category} value={category}>
                      {category}
                    </option>
                  ))}
                </select>
              ) : (
                <input
                  className="inp"
                  id={`${ids}-name`}
                  value={typing}
                  maxLength={120}
                  placeholder="game"
                  onChange={(event) => setTyping(event.target.value)}
                  onKeyDown={(event) => event.key === "Enter" && add()}
                />
              )}
            </div>
            <div className="fld" style={{ width: 130, maxWidth: "100%" }}>
              <label htmlFor={`${ids}-group`}>Group</label>
              <select
                className="inp"
                id={`${ids}-group`}
                value={verdict}
                onChange={(event) => setVerdict(event.target.value as Verdict)}
              >
                <Groups />
              </select>
            </div>
            <div className="fld">
              {/* Beside the boxes, not beside their names. */}
              <span aria-hidden style={{ fontSize: 12, visibility: "hidden" }}>
                Add
              </span>
              <Button icon="plus" onClick={add}>
                Add
              </Button>
            </div>
          </div>
          {problem && (
            <p className="small problem" role="alert" style={{ marginBottom: 8 }}>
              {problem}
            </p>
          )}
          <p className="small muted" style={{ marginBottom: 8 }}>
            Nobody has to open it first. WhatsApp also finds WhatsApp.Root, and Chrome finds Google Chrome. A website
            covers its pages and what stands under it.
          </p>
          <div className="row" style={{ marginBottom: 12 }}>
            <Button small icon="layers" onClick={() => setAsking("template")}>
              Add a template
            </Button>
            {others.length > 0 && (
              <Button small icon="document" onClick={() => setAsking("copy")}>
                Copy from another list
              </Button>
            )}
            <Button small icon="upload" onClick={() => setAsking("sheet")}>
              Add from a sheet
            </Button>
          </div>
        </>
      )}
      <div className="row" style={{ marginBottom: 8 }}>
        <Chips
          label="Show"
          options={[
            ["all", `All ${named.length}`] as const,
            ...verdicts.map((one) => [one, `${verdictWords[one]} ${counts[one]}`] as const),
          ]}
          chosen={shown}
          choose={(next) => {
            show(next);
            turn(1);
          }}
        />
        <span className="sp" />
        <input
          className="inp"
          type="search"
          style={{ width: 200 }}
          aria-label="Search in this list"
          placeholder="Search"
          value={find}
          onChange={(event) => {
            setFind(event.target.value);
            turn(1);
          }}
        />
      </div>
      <Table
        rows={found.slice((open - 1) * namesOnAPage, open * namesOnAPage)}
        rowKey={keyOf}
        empty={
          named.length
            ? "Nothing matches."
            : readOnly
              ? "Nothing is on this list yet."
              : "Nothing yet. Add names above, or start with a template."
        }
        columns={[
          {
            head: "App or website",
            wrap: true,
            cell: (entry) => (
              // One part, so that a phone keeps the icon beside the name.
              <span>
                <Icon name={aboutKinds[entry.kind][1]} size={14} /> {entry.name}{" "}
                {!readOnly && was.get(keyOf(entry))?.verdict !== entry.verdict && (
                  <span className="small subtle">· not saved yet</span>
                )}
              </span>
            ),
          },
          {
            head: "Kind",
            cell: (entry) =>
              entry.isGuess && !was.has(keyOf(entry)) ? (
                <select
                  className="inp"
                  style={{ width: 110, height: 26 }}
                  aria-label={`Kind of ${entry.name}`}
                  value={entry.kind}
                  onChange={(event) => {
                    const { kind, name, verdict } = { ...entry, kind: event.target.value as EntryKind };
                    const next = { kind, name, verdict, isGuess: true as const };
                    const why = whyNot(kind, name, categories);
                    setProblem(why && `${inShort(name)} ${why}.`);
                    if (why) return;
                    if (!draft.some((one) => keyOf(one) === keyOf(next))) change(entry, next);
                  }}
                >
                  <option value="app">App</option>
                  <option value="site">Website</option>
                </select>
              ) : (
                aboutKinds[entry.kind][0]
              ),
          },
          {
            head: "Group",
            cell: (entry) =>
              readOnly ? (
                <GroupMark verdict={entry.verdict} />
              ) : (
                <select
                  className="inp"
                  style={{ width: 140, height: 26 }}
                  aria-label={`Group for ${entry.name}`}
                  value={entry.verdict}
                  onChange={(event) => change(entry, regroup(entry, event.target.value as Verdict))}
                >
                  <Groups />
                </select>
              ),
          },
          ...(readOnly
            ? []
            : [
                {
                  head: "",
                  cell: (entry: DraftEntry) => (
                    <Button
                      small
                      look="quiet"
                      icon="close"
                      aria-label={`Remove ${entry.name}`}
                      onClick={() => change(entry, null)}
                    />
                  ),
                },
              ]),
        ]}
      />
      <Pager page={open} size={namesOnAPage} total={found.length} turn={turn} />
      <div className="fld" style={{ marginTop: 16, marginBottom: 0, maxWidth: 340 }}>
        <label htmlFor={`${ids}-rest`}>Everything that is not on this list</label>
        <select
          className="inp"
          id={`${ids}-rest`}
          value={restOf(draft) ?? ""}
          disabled={readOnly}
          onChange={(event) => setDraft((now) => withRest(now, (event.target.value as Verdict) || null))}
        >
          <option value="">
            {props.isCompany ? "Neutral, and shown as not on a list" : "Ask the next list (usual choice)"}
          </option>
          {verdicts.map((one) => (
            <option key={one} value={one}>
              {verdictWords[one]}
            </option>
          ))}
        </select>
      </div>
      {asking === "template" && (
        <FormPopup
          title="Add a template"
          save={async (typed) => put(templates.find(({ id }) => id === typed.get("template"))!.entries, true)}
          saveLabel="Add"
          onClose={close}
        >
          <TemplateChoice />
          <p className="note">What is on the list already stays as it is.</p>
        </FormPopup>
      )}
      {asking === "copy" && (
        <FormPopup
          title="Copy from another list"
          save={async (typed) => {
            const entries = await readEntries(String(typed.get("list")));
            return entries
              ? put(
                  entries.filter(({ kind }) => kind !== "rest"),
                  true,
                )
              : { ok: false, problem: "Couldn't read that list. Try again." };
          }}
          saveLabel="Add"
          onClose={close}
        >
          <SelectField
            name="list"
            label="List"
            options={others.map(({ id, name }) => ({ value: id ?? "company", label: listName(name) }))}
          />
          <p className="note">What is on this list already stays as it is.</p>
        </FormPopup>
      )}
      {asking === "sheet" && (
        <FormPopup
          title="Add from a sheet"
          save={async (typed) => {
            const file = typed.get("file");
            const read = file instanceof File ? await readList(file, words) : { problem: "Choose a spreadsheet." };
            if ("problem" in read) return { ok: false, fields: { file: read.problem } };
            return addRows(read.rows, categories, put);
          }}
          saveLabel="Add"
          onClose={close}
        >
          <TextField
            type="file"
            name="file"
            label="Spreadsheet (.xlsx or .csv)"
            hint="App or website, and group. Every row goes into this list, whatever stands under Profile and Applies to."
            accept=".xlsx,.csv"
            style={{ padding: 4 }}
          />
          <p className="note">
            To fill several profiles at once, use &quot;Upload a sheet&quot; on the page with all profiles.
          </p>
        </FormPopup>
      )}
    </>
  );
}

const Groups = (): ReactNode =>
  verdicts.map((verdict) => (
    <option key={verdict} value={verdict}>
      {verdictWords[verdict]}
    </option>
  ));

const inShort = (name: string) => (name ? `"${name.length > 40 ? `${name.slice(0, 40)}…` : name}"` : "");

/** The rows of a sheet as entries that aren't saved yet. Rows that can't be used are named. */
function addRows(
  rows: { row: number; kind: string; name: string; group: string }[],
  categories: string[],
  put: (entries: DraftEntry[], onlyNew: boolean) => SaveResult,
): SaveResult {
  const wrong: string[] = [];
  const good = rows.flatMap(({ row, kind, name, group }) => {
    const verdict = verdicts.find((one) => one === group.toLowerCase());
    const is = kind === "" ? null : (Object.keys(aboutKinds) as EntryKind[]).find((one) => one === kind);
    const why = !name
      ? "has no name"
      : !verdict
        ? `has the group ${inShort(group) || "nothing"}, not Productive, Neutral or Unproductive`
        : is === undefined
          ? `has the kind ${inShort(kind)}, which isn't one`
          : whyNot(is, name, categories) && `${inShort(name)} ${whyNot(is, name, categories)}`;
    if (verdict && is !== undefined && !why) return [draftOf(is, name, verdict)];
    wrong.push(`row ${row}: ${why}`);
    return [];
  });
  const why = `Not read: ${wrong.slice(0, 10).join("; ")}${wrong.length > 10 ? `; and ${wrong.length - 10} more` : ""}.`;
  if (!good.length) return { ok: false, fields: { file: why } };
  const answer = put(good, false);
  return wrong.length ? { ok: true, unfinished: `${why} The others are added, and not saved yet.` } : answer;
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
