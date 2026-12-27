"use client";

import { unstable_rethrow, useRouter } from "next/navigation";
import { useId, useMemo, useRef, useState, useTransition } from "react";
import { dayOf } from "@/lib/dates";
import { count } from "@/lib/formats";
import type { ScopeChoices } from "@/modules/scope/picker";
import { itemsToSend, type ScopeItem, type ScopePreview } from "@/modules/scope/scope";
import { useTerms } from "@/modules/words/context";
import { CantSave } from "@/ui/blocks";
import { Button, ButtonLink } from "@/ui/button";
import { FormPopup, type SaveResult } from "@/ui/form";
import { PageHead, Panel } from "@/ui/page";
import { showToast } from "@/ui/toast";
import { previewCovers, removeProfile, saveLists, usedThere } from "./actions";
import { ShareBar, ShareList } from "./answers";
import {
  changesOf,
  judge,
  keyOf,
  minutesOf,
  rest,
  restOf,
  suggestionsFor,
  withAnswer,
  type DraftEntry,
  type Named,
} from "./draft";
import {
  freeName,
  listName,
  named,
  pickName,
  picksOn,
  profilesPage,
  sheetAddress,
  type ProfilePage,
  type Since,
  type UsedThere,
  type Verdict,
} from "./list";
import { ItsRules, ReadOnce, ruleFor, WhatHappens, type Act } from "./read-once";
import { Whose } from "./whose";
import { MoreChoices, SinceField, WorkThere, type Draft } from "./work-there";

const nothing: UsedThere = { found: 0, rows: [], kinds: [] };
type Step = "whose" | "work" | "read";
const steps: Record<Step, [string, string]> = {
  whose: ["Whose computers", "Tick everything that should have the same answers."],
  work: ["What is work there", "DayDesk has answered what it knows. Answer the rest, or leave it for later."],
  read: ["Read and save", "This is everything that will be saved."],
};

type Props = {
  page: ProfilePage;
  /** Whom a new one is for, when someone comes from a line of the page. */
  start?: ScopeItem[];
  /** What was used there. Nothing while nobody is ticked. */
  used?: UsedThere;
  covers?: ScopePreview;
  choices: ScopeChoices;
  timeZone: string;
  me: string;
  /** Whether the reader sees rules, and may make one. */
  rules: "none" | "see" | "make";
};

/** One profile, set up in three steps, with how the last 30 days would look beside them (S82). The whole company's has no name and is
 * for everyone, so it has two steps. */
export function ProfileEditor({ page, start = [], used: first, covers: counted, choices, timeZone, me, rules }: Props) {
  const { may_change, categories, places, others } = page;
  const saved = page.profile;
  const isCompany = saved?.id === null;
  const which = saved ? (saved.id ?? "company") : "new";
  const words = useTerms();
  const router = useRouter();
  const [scope, setScope] = useState<ScopeItem[]>(saved?.scope ?? start);
  const [step, setStep] = useState<Step>(isCompany || picksOn(scope, "include").length ? "work" : "whose");
  const [used, setUsed] = useState(first ?? nothing);
  const [covers, setCovers] = useState(counted);
  const [entries, setEntries] = useState<DraftEntry[]>(saved?.entries ?? []);
  const [refused, setRefused] = useState<ReadonlySet<string>>(new Set());
  const [added, setAdded] = useState<Named[]>([]);
  const [since, setSince] = useState<Since>("today");
  const [act, setAct] = useState<Act>("count");
  const [typedName, setName] = useState(saved?.name ?? undefined);
  const [problems, setProblems] = useState<string[]>();
  const [removing, setRemoving] = useState(false);
  const [saving, startSaving] = useTransition();
  const [loading, startLoading] = useTransition();
  const asked = useRef(0);

  const picks = picksOn(scope, "include");
  const names = picks.map((pick) => pickName(pick, words));
  const name =
    typedName ??
    freeName(
      picks.map((pick) => pick.label?.split(" › ").at(-1) ?? "").filter(Boolean),
      (others ?? []).map((other) => other.name),
    );
  /** What is saved never changes by itself. Suggestions count at once only where there is nothing yet. */
  const isEmpty = may_change && !saved?.entries.length;
  const suggestions = useMemo(
    () => (may_change ? suggestionsFor(used, { entries, refused, categories }) : []),
    [may_change, used, entries, refused, categories],
  );
  const draft: Draft = useMemo(
    () => ({
      entries: isEmpty ? [...entries, ...suggestions] : entries,
      suggested: isEmpty ? suggestions : [],
      offered: isEmpty ? [] : suggestions,
      added,
    }),
    [isEmpty, entries, suggestions, added],
  );
  const minutes = useMemo(() => minutesOf(used.rows, draft.entries, categories), [used, draft, categories]);
  const open = useMemo(
    () => used.rows.filter((row) => !judge(row, draft.entries, categories).verdict).map((row) => row.name),
    [used, draft, categories],
  );
  const changes = changesOf(saved?.entries ?? [], draft.entries);
  const isMoved = JSON.stringify(itemsToSend(scope)) !== JSON.stringify(itemsToSend(saved?.scope ?? []));

  /** Whom it is for changes what was used there. The last question asked is the one that counts. */
  const pick = (next: ScopeItem[]) => {
    setScope(next);
    const mine = ++asked.current;
    if (!picksOn(next, "include").length) return setUsed(nothing);
    startLoading(async () => {
      const [found, whom] = await Promise.all([usedThere(which, next), previewCovers(next)]);
      startLoading(() => {
        if (asked.current !== mine) return;
        if (found) setUsed(found);
        else showToast("Couldn't look up what was used there. Tick it again.");
        setCovers(whom);
      });
    });
  };
  const answer = ({ kind, name: called, isGuess }: Named, verdict: Verdict | null) => {
    const about: Named = { kind, name: called, ...(isGuess && { isGuess }) };
    const is = (one: { kind: Named["kind"]; name: string }) => keyOf(one) === keyOf(about);
    if (entries.find(is)?.verdict === verdict) setEntries(withAnswer(entries, about, null));
    else if (draft.suggested.find(is)?.verdict === verdict) setRefused(new Set([...refused, keyOf(about)]));
    else setEntries(withAnswer(entries, about, verdict));
  };

  const go = (next: Step) => {
    setStep(next);
    window.scrollTo(0, 0);
  };
  const leave = (work: () => Promise<SaveResult>) =>
    startSaving(async () => {
      const result = await work().catch((error): SaveResult => {
        unstable_rethrow(error);
        return { ok: false, problem: "Couldn't save. Try again." };
      });
      if (!result.ok) return startSaving(() => setProblems([result.problem ?? "Couldn't save. Try again."]));
      router.push(profilesPage);
      showToast(result.done ?? "Saved");
    });
  const save = () => {
    const found = [
      !isCompany && name.trim().length < 2 && "Give the profile a name.",
      changes.length > 5000 && "5,000 answers is the most at a time.",
      scope.length > 500 && "500 ticks is the most. Take fewer, wider ones.",
    ].filter((problem) => typeof problem === "string");
    if (found.length) return setProblems(found);
    leave(() =>
      saveLists(
        [
          {
            which,
            // Only what changed, so that nobody undoes what someone else did meanwhile.
            typed: {
              ...(!isCompany && name.trim() !== (saved?.name ?? "") && { name }),
              ...(isMoved && { scope }),
              changes,
            },
            rule: mayRule ? ruleFor(act, isCompany ? listName(null) : name.trim(), me) : undefined,
          },
        ],
        since,
      ),
    );
  };

  const hasRules = Boolean(page.rules?.length);
  const mayRule = rules === "make" && !hasRules;
  const order: Step[] = isCompany ? ["work", "read"] : ["whose", "work", "read"];
  const at = order.indexOf(step);
  const canGoOn = isCompany || picks.length > 0;
  const [before, after] = [order[at - 1], order[at + 1]];
  const whom = isCompany ? listName(null) : named(names, 3);
  const title = saved ? listName(saved.name) : whom ? `Set up ${whom}` : "Set up a profile";
  const where = isCompany ? "in the whole company" : picks.length === 1 ? `at ${names[0]}` : "at these computers";
  const isUntouched = !entries.length || (saved !== null && !changes.length);

  const aside = (
    <aside id="rsum">
      <div className="card">
        <div className="ch">
          <h2 className="card-title">How the last 30 days {may_change ? "would look" : "look"}</h2>
        </div>
        <div className="cb" aria-busy={loading}>
          <p className="small muted" style={{ overflowWrap: "anywhere" }}>
            {whom || "Nobody yet"}
            {covers &&
              `: ${[(covers.people.length > 0 || !covers.devices) && count(covers.people.length, "person", "people"), covers.devices && count(covers.devices, "shared computer")].filter(Boolean).join(", ")}`}
          </p>
          {canGoOn ? (
            <>
              <ShareBar minutes={minutes} />
              <ShareList minutes={minutes} />
              <p className="small muted" style={{ marginTop: 10 }}>
                {!used.rows.length
                  ? "Nothing was used there yet. Your answers count from the first time someone opens it."
                  : open.length
                    ? "What has no answer counts as neutral."
                    : "Every app and website has an answer."}
                {may_change && (open.length ? " You can save now and answer later. " : " ")}
                {may_change && "Nothing changes before you save."}
              </p>
            </>
          ) : (
            <p className="small muted" style={{ marginTop: 8 }}>
              Tick whose computers it is for.
            </p>
          )}
          {saved?.updated_at && (
            <p className="small muted" style={{ marginTop: 8 }}>
              Last changed {dayOf(saved.updated_at, timeZone)}
              {saved.by && ` by ${saved.by}`}
            </p>
          )}
        </div>
      </div>
    </aside>
  );
  const list = (
    <WorkThere
      used={used}
      isLoading={loading}
      draft={draft}
      categories={categories}
      where={where}
      readOnly={!may_change}
      answer={answer}
      takeAll={() => setEntries([...entries, ...draft.offered])}
      add={(one) => setAdded((now) => [one, ...now.filter((other) => keyOf(other) !== keyOf(one))])}
      sheet={
        may_change &&
        isUntouched &&
        !isMovedAway(saved, isMoved, start, scope) && (
          <ButtonLink
            small
            icon="table"
            href={sheetAddress(saved ? which : `${start[0]!.kind}:${start[0]!.target_id}`)}
          >
            Fill it in Excel instead
          </ButtonLink>
        )
      }
    >
      {may_change && (
        <MoreChoices
          rest={restOf(entries)}
          setRest={(verdict) => setEntries(withAnswer(entries, rest, verdict))}
          {...{ scope, isCompany, since, setSince, choices }}
          setScope={pick}
          places={places ?? []}
        />
      )}
    </WorkThere>
  );

  if (!may_change)
    return (
      <>
        <PageHead
          back={{ href: profilesPage, label: "Productivity Profiles" }}
          title={title}
          description="You can view these answers. Only roles with edit rights on Productivity Profiles can change them."
        />
        <div className="rgrid">
          <div className="stack">
            <ReadOnce scope={scope} isCompany={isCompany} entries={entries} open={open} />
            {hasRules && <ItsRules rules={page.rules!} id={saved!.id} mayMake={false} isMoved={false} />}
            {list}
          </div>
          {aside}
        </div>
      </>
    );
  return (
    <>
      <PageHead
        back={{ href: profilesPage, label: "Productivity Profiles" }}
        title={title}
        description={saved && step === "work" ? "Change an answer, or answer what is new." : steps[step][1]}
        actions={
          saved?.id && (
            <Button look="quiet" disabled={saving} onClick={() => setRemoving(true)}>
              Remove
            </Button>
          )
        }
      />
      <nav className="pf-steps" aria-label="Steps" style={isCompany ? { gridTemplateColumns: "1fr 1fr" } : undefined}>
        {order.map((one, n) => (
          <button
            key={one}
            type="button"
            className={one === step ? "on" : n < at ? "done" : undefined}
            aria-current={one === step ? "step" : undefined}
            disabled={saving || (n > 0 && !canGoOn)}
            onClick={() => go(one)}
          >
            <span className="rnum">{n + 1}</span>
            {steps[one][0]}
          </button>
        ))}
      </nav>
      <div className="rgrid">
        <fieldset className="stack rform" disabled={saving}>
          {step === "whose" && (
            <Whose
              scope={scope}
              saved={saved?.scope ?? []}
              places={places ?? []}
              others={others ?? []}
              choices={choices}
              change={pick}
            />
          )}
          {/* It stays as it was left while someone looks at another step. */}
          <div className="stack" style={step === "work" ? undefined : { display: "none" }}>
            {list}
          </div>
          {step === "read" && (
            <>
              <ReadOnce {...{ scope, isCompany, open, since }} entries={draft.entries} />
              {hasRules ? (
                <ItsRules rules={page.rules!} id={saved!.id} mayMake={rules === "make"} isMoved={isMoved} />
              ) : (
                mayRule && (
                  <WhatHappens
                    act={act}
                    setAct={setAct}
                    background={covers?.people.filter(({ mode }) => mode === "background").length ?? 0}
                  />
                )
              )}
              {!isCompany && <NameBox name={name} setName={setName} isNew={!saved} />}
            </>
          )}
          <div className="pf-foot">
            {before ? (
              <Button onClick={() => go(before)}>Back</Button>
            ) : (
              <ButtonLink href={profilesPage}>Cancel</ButtonLink>
            )}
            <span className="sp" />
            {after ? (
              <Button look="main" disabled={!canGoOn} onClick={() => go(after)}>
                Next: {steps[after][0].toLowerCase()}
              </Button>
            ) : (
              <Button look="main" disabled={saving || loading || !canGoOn} onClick={save}>
                {saving ? "Saving…" : "Save"}
              </Button>
            )}
          </div>
        </fieldset>
        {aside}
      </div>
      {removing && saved?.id && <Remove id={saved.id} name={title} onClose={() => setRemoving(false)} />}
      {problems && <CantSave problems={problems} onClose={() => setProblems(undefined)} />}
    </>
  );
}

/** The sheet knows only what is saved, or one counter or team that has nothing yet. */
const isMovedAway = (saved: ProfilePage["profile"], isMoved: boolean, start: ScopeItem[], scope: ScopeItem[]) =>
  saved ? isMoved : start.length !== 1 || JSON.stringify(start) !== JSON.stringify(scope);

function NameBox({ name, setName, isNew }: { name: string; setName: (name: string) => void; isNew: boolean }) {
  const box = useId();
  return (
    <Panel title="Name">
      <input
        className="inp"
        style={{ maxWidth: 420 }}
        value={name}
        maxLength={60}
        autoComplete="off"
        aria-label="Name"
        aria-describedby={box}
        onChange={(event) => setName(event.target.value)}
      />
      <p className="small muted" id={box} style={{ marginTop: 8 }}>
        {isNew ? "DayDesk named it after whom it is for. Change it if you like." : "It stands in reports and rules."}
      </p>
    </Panel>
  );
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
      <p style={{ marginBottom: 12 }}>
        Its people and computers follow the other profiles and the whole company again.
      </p>
      <SinceField since={since} setSince={setSince} />
    </FormPopup>
  );
}
