"use client";

import Link from "next/link";
import { unstable_rethrow, useRouter } from "next/navigation";
import { Fragment, useEffect, useId, useState, useTransition, type ReactNode } from "react";
import { isAddress, withChosen } from "@/modules/email-box/chosen";
import { EmailBox } from "@/modules/email-box/email-box";
import { profileAddress } from "@/modules/profiles/list";
import { ScopePicker, type ScopeChoices } from "@/modules/scope/picker";
import { itemsToSend } from "@/modules/scope/scope";
import { useTerms } from "@/modules/words/context";
import { Block, CantSave, Warning } from "@/ui/blocks";
import { Button, ButtonLink } from "@/ui/button";
import { Segments } from "@/ui/chips";
import { Popup } from "@/ui/dialog";
import type { SaveResult } from "@/ui/form";
import { Icon } from "@/ui/icon";
import { Facts, PageHead } from "@/ui/page";
import { showToast } from "@/ui/toast";
import { deleteRule, previewRule, saveRule } from "./actions";
import {
  actionNames,
  conditionNames,
  dayNames,
  holdsBack,
  interactiveOnly,
  kindNames,
  onTheDevice,
  ownerships,
  deviceUses,
  profileParts,
  problemsIn,
  ruleTypes,
  rulesPage,
  sentence,
  startOf,
  tellSomeone,
  typeNames,
  type ActionName,
  type Actions,
  type Conditions,
  type Named,
  type ProfilePart,
  type RulePage,
  type RulePreview,
  type RuleType,
  type RuleWords,
  type Trigger,
} from "./rules";
import { TrialList } from "./trial";

const blank: RuleWords = {
  trigger: {},
  scope: [],
  valid_mode: "always",
  valid_until: null,
  conditions: {},
  actions: {},
};
const starts: { [Name in ActionName]?: Actions[Name] } = {
  shots: 5,
  rec: 2,
  push_users: [],
  email_to: [],
};

type Company = RulePage["company"];
type Change = (part: Partial<RuleWords>) => void;

/** One rule in five blocks, with what it says beside them (S71). */
export function RuleEditor(props: {
  page: RulePage;
  choices: ScopeChoices;
  /** What a new rule begins with, for someone who comes from a profile. */
  start?: Pick<RuleWords, "type" | "trigger" | "profile_name">;
  timeZone: string;
}) {
  const { page, choices, timeZone } = props;
  const { may_change, company, categories, profiles = [], can_push } = page;
  const saved = page.rule;
  const router = useRouter();
  const nameBox = useId();
  const [name, setName] = useState(saved?.name ?? "");
  const [rule, setRule] = useState<RuleWords>(saved ?? { ...blank, ...props.start });
  // What is typed in the email box and not chosen yet, and whether someone is ticked and not added yet.
  const [left, setLeft] = useState("");
  const [waiting, setWaiting] = useState(false);
  const [problems, setProblems] = useState<string[]>();
  const [deleting, setDeleting] = useState(false);
  const [saving, start] = useTransition();
  const change: Change = (part) => setRule((now) => ({ ...now, ...part }));

  const leave = (work: () => Promise<SaveResult>, done?: string) =>
    start(async () => {
      const result = await work().catch((error): SaveResult => {
        unstable_rethrow(error);
        return { ok: false, problem: "Couldn't save. Try again." };
      });
      if (!result.ok) return start(() => setProblems([result.problem ?? "Couldn't save. Try again."]));
      router.push(rulesPage);
      showToast(result.done ?? done ?? "Saved");
    });
  const save = () => {
    const found = problemsIn(name, rule, { left, waiting });
    if (found.length) return setProblems(found);
    const { email_to } = rule.actions;
    const typed = left.trim();
    const whole =
      email_to && isAddress(typed)
        ? { ...rule, actions: { ...rule.actions, email_to: withChosen(email_to, { email: typed }) } }
        : rule;
    leave(() => saveRule(saved?.id ?? null, name, whole));
  };

  return (
    <>
      <PageHead
        back={{ href: rulesPage, label: "Rules" }}
        title={saved?.name ?? "New rule"}
        description={
          may_change
            ? "Fill the five blocks. The sentence on the right is exactly what the rule will do."
            : "You can view this rule. Only roles with edit rights on Rules can change it."
        }
      />
      {saved?.actions.trial && page.trial && <TrialList trial={page.trial} timeZone={timeZone} />}
      <div className="rgrid">
        <fieldset className="stack rform" disabled={!may_change || saving}>
          <div className="fld">
            <label htmlFor={nameBox}>Rule name</label>
            <input
              className="inp"
              id={nameBox}
              value={name}
              maxLength={80}
              placeholder="For example: Screenshots when shopping sites open in Sales"
              onChange={(event) => setName(event.target.value)}
            />
          </div>
          <Block number={1} title="Type">
            <div className="tgrid">
              {typeNames.map((type) => {
                const [label, icon, about] = ruleTypes[type];
                return (
                  <button
                    key={type}
                    type="button"
                    className={rule.type === type ? "tcard on" : "tcard"}
                    aria-pressed={rule.type === type}
                    onClick={() => {
                      if (type === rule.type) return;
                      const { block, ask: _ask, trial: _trial, ...others } = rule.actions;
                      const blocks = block && (type === "web" || type === "profile");
                      change({
                        type,
                        trigger: startOf(type, company.private_limit),
                        actions: {
                          ...others,
                          ...(blocks && { block }),
                          ...(blocks && type === "profile" && { trial: true }),
                        },
                      });
                    }}
                  >
                    <Icon name={icon} size={16} />
                    <b>{label}</b>
                    <small>{about}</small>
                  </button>
                );
              })}
            </div>
          </Block>
          <Block number={2} title="What triggers it">
            <TriggerForm
              type={rule.type}
              trigger={rule.trigger}
              change={(part, profile_name = rule.profile_name) =>
                change({ trigger: { ...rule.trigger, ...part }, profile_name })
              }
              company={company}
              categories={categories}
              profiles={profiles}
              profileName={rule.profile_name}
            />
          </Block>
          <Block number={3} title="Who it applies to" about="Same picker as viewing scope in User Master">
            <ScopePicker
              name="scope"
              start={rule.scope}
              choices={choices}
              note="monitored people only"
              readOnly={!may_change}
              counted={may_change}
              monitored
              onChange={(scope) => change({ scope })}
              onWaiting={setWaiting}
            />
          </Block>
          <Block number={4} title="When it is valid">
            <Validity rule={rule} change={change} />
          </Block>
          <Block
            number={5}
            title="What happens"
            about="Tick any number, for example push and email to the manager plus a screenshot every minute for 5 minutes"
          >
            <div className="racts">
              {(
                [
                  ["On the device", onTheDevice, "0 0 6px"],
                  ["Tell someone", tellSomeone, "14px 0 6px"],
                ] as const
              ).map(([title, names, margin]) => (
                <Fragment key={title}>
                  <div className="overline" style={{ margin }}>
                    {title}
                  </div>
                  {names.map((action) => (
                    <ActionRow
                      key={action}
                      name={action}
                      rule={rule}
                      number={saved?.number}
                      company={company}
                      mayChange={may_change}
                      set={(actions) => {
                        change({ actions });
                        if (!actions.email_to) setLeft("");
                      }}
                    >
                      {(action === "block" || action === "ask") && rule.actions[action] && holdsBack(rule) && (
                        <OnTrial
                          blocks={action === "block"}
                          actions={rule.actions}
                          change={(actions) => change({ actions })}
                        />
                      )}
                      {action === "push_users" && rule.actions.push_users && (
                        <Users
                          chosen={rule.actions.push_users}
                          offered={can_push}
                          readOnly={!may_change}
                          change={(push_users) => change({ actions: { ...rule.actions, push_users } })}
                        />
                      )}
                      {action === "email_to" && rule.actions.email_to && (
                        <EmailBox
                          name="email_to"
                          label="Search people or type an email address"
                          isBare
                          first={rule.actions.email_to}
                          onChange={(email_to, typed) => {
                            setLeft(typed);
                            setRule((now) =>
                              now.actions.email_to ? { ...now, actions: { ...now.actions, email_to } } : now,
                            );
                          }}
                        />
                      )}
                    </ActionRow>
                  ))}
                </Fragment>
              ))}
            </div>
          </Block>
        </fieldset>
        <aside id="rsum">
          <Summary rule={rule} counted={may_change} tooOld={page.too_old ?? undefined}>
            <ButtonLink href={rulesPage}>Cancel</ButtonLink>
            {saved && may_change && (
              <Button look="quiet" disabled={saving} onClick={() => setDeleting(true)}>
                Delete
              </Button>
            )}
            <span className="sp" />
            {may_change && (
              <Button look="main" disabled={saving} onClick={save}>
                {saving ? "Saving…" : saved ? "Save rule" : "Create rule"}
              </Button>
            )}
          </Summary>
        </aside>
      </div>
      {deleting && saved && (
        <Popup title="Delete this rule?" onClose={() => setDeleting(false)}>
          <div className="bb">
            <p>{saved.name} stops on every device within 1 minute. Alerts it already raised stay.</p>
          </div>
          <div className="bf">
            <Button onClick={() => setDeleting(false)}>Cancel</Button>
            <Button
              look="danger"
              onClick={() => {
                setDeleting(false);
                leave(() => deleteRule(saved.id), "Rule deleted");
              }}
            >
              Delete
            </Button>
          </div>
        </Popup>
      )}
      {problems && <CantSave problems={problems} onClose={() => setProblems(undefined)} />}
    </>
  );
}

function Box(props: {
  label: string;
  value: string;
  onType: (text: string) => void;
  type?: "text" | "time" | "date";
  placeholder?: string;
  /** Its width, or the rest of the row. */
  width?: number;
  most?: number;
  list?: string[];
}) {
  const id = useId();
  return (
    <div className="fld" style={props.width ? { width: props.width, maxWidth: "100%" } : { flex: 1, minWidth: 160 }}>
      <label htmlFor={id}>{props.label}</label>
      <input
        className="inp"
        id={id}
        type={props.type ?? "text"}
        value={props.value}
        placeholder={props.placeholder}
        maxLength={props.most}
        list={props.list && `${id}-list`}
        onChange={(event) => props.onType(event.target.value)}
      />
      {props.list && (
        <datalist id={`${id}-list`}>
          {props.list.map((one) => (
            <option key={one} value={one} />
          ))}
        </datalist>
      )}
    </div>
  );
}

type NumberProps = { value: number | undefined; onType: (number: number | undefined) => void };
/** An empty box isn't 0. */
const numberBox = ({ value, onType }: NumberProps) => ({
  type: "number",
  value: value ?? "",
  onChange: (event: { target: HTMLInputElement }) =>
    onType(event.target.value === "" ? undefined : event.target.valueAsNumber),
});

function NumberBox({
  label,
  width,
  least = 1,
  ...rest
}: NumberProps & { label: string; width: number; least?: number }) {
  const id = useId();
  return (
    <div className="fld" style={{ width, maxWidth: "100%" }}>
      <label htmlFor={id}>{label}</label>
      <input className="inp" id={id} min={least} {...numberBox(rest)} />
    </div>
  );
}

/** Small buttons of which any number can be on. */
function Ticks<Value extends string | number>(props: {
  label: string;
  options: readonly (readonly [Value, string])[];
  chosen: Value[];
  change: (chosen: Value[]) => void;
}) {
  const { label, options, chosen, change } = props;
  return (
    <div className="row" role="group" aria-label={label}>
      {options.map(([value, words]) => {
        const on = chosen.includes(value);
        return (
          <button
            key={value}
            type="button"
            className={on ? "chip on" : "chip"}
            aria-pressed={on}
            onClick={() => change(on ? chosen.filter((one) => one !== value) : [...chosen, value])}
          >
            {words}
          </button>
        );
      })}
    </div>
  );
}

function TriggerForm(props: {
  type?: RuleType;
  trigger: Trigger;
  change: (part: Trigger, profileName?: string | null) => void;
  company: Company;
  categories: string[];
  profiles: Named[];
  profileName?: string | null;
}) {
  const { type, trigger, change, company } = props;
  const minutes = { value: trigger.minutes, onType: (minutes?: number) => change({ minutes }) };
  const kinds = type && kindNames[type] && (
    <Ticks
      label="What to watch for"
      options={Object.entries(kindNames[type])}
      chosen={trigger.kinds ?? []}
      change={(kinds) => change({ kinds })}
    />
  );
  switch (type) {
    case undefined:
      return <p className="small muted">Pick a type first.</p>;
    case "web":
      return (
        <div className="row" style={{ gap: 12, alignItems: "flex-end" }}>
          <Box
            label="Site, app or category"
            placeholder="youtube.com, or Category: Shopping"
            most={120}
            list={props.categories.map((category) => `Category: ${category}`)}
            value={trigger.what ?? ""}
            onType={(what) => change({ what })}
          />
          <NumberBox label="For at least (minutes)" width={160} least={0} {...minutes} />
        </div>
      );
    case "profile":
      return (
        <ProfileTrigger
          {...props}
          minutes={<NumberBox label="For at least (minutes)" width={160} least={0} {...minutes} />}
        />
      );
    case "word":
      return (
        <>
          <div className="row" style={{ gap: 12, alignItems: "flex-end" }}>
            <Box
              label="Word or phrase"
              placeholder="Submission failed"
              most={100}
              value={trigger.what ?? ""}
              onType={(what) => change({ what })}
            />
            <Box
              label="Only in these apps (optional)"
              placeholder="icegate.gov.in"
              most={200}
              value={trigger.apps ?? ""}
              onType={(apps) => change({ apps })}
            />
          </div>
          <p className="small muted">
            Read on the device from the front window every few seconds. A recording can include the 30 seconds before
            the word appeared.
          </p>
        </>
      );
    case "idle":
      return <NumberBox label="Idle longer than (minutes)" width={220} {...minutes} />;
    case "late":
      return (
        <NumberBox label="Grace after shift start or before shift end (minutes)" width={340} least={0} {...minutes} />
      );
    case "hours":
      return (
        <div className="row" style={{ gap: 12 }}>
          <Box type="time" label="From" width={160} value={trigger.from ?? ""} onType={(from) => change({ from })} />
          <Box type="time" label="To" width={160} value={trigger.to ?? ""} onType={(to) => change({ to })} />
        </div>
      );
    case "usb":
      return kinds;
    case "signin":
      return (
        <div className="row" style={{ gap: 12 }}>
          <NumberBox label="Failed sign-ins" width={160} value={trigger.tries} onType={(tries) => change({ tries })} />
          <NumberBox label="Within (minutes)" width={160} {...minutes} />
        </div>
      );
    case "priv":
      return (
        <NumberBox
          label={`Over (minutes a day) · company limit is ${company.private_limit}`}
          width={300}
          {...minutes}
        />
      );
    case "offline":
      return <NumberBox label="Silent for (minutes, during shift)" width={260} {...minutes} />;
    case "pattern":
      return (
        <>
          <NumberBox label="Mismatch lasts at least (minutes)" width={260} {...minutes} />
          <p className="small muted">
            Compares typing speed, rhythm and mouse use with the usual person. One-person and multi-user devices only;
            Shared devices are skipped.
          </p>
        </>
      );
    case "tamper":
      return (
        <>
          {kinds}
          <p className="small muted">
            Screenshots and recordings can&apos;t run while DayDesk is stopped; notify actions still send.
          </p>
        </>
      );
    case "clip":
      return (
        <>
          <Box
            label="Word or number"
            placeholder="Price list"
            width={320}
            most={100}
            value={trigger.what ?? ""}
            onType={(what) => change({ what })}
          />
          {!company.clipboard && (
            <Warning>
              Clipboard logging is off for the company, so this rule won&apos;t fire until it is switched on (Settings ›
              Company Defaults).
            </Warning>
          )}
        </>
      );
  }
}

function ProfileTrigger(props: {
  trigger: Trigger;
  change: (part: Trigger, profileName?: string | null) => void;
  profiles: Named[];
  profileName?: string | null;
  minutes: ReactNode;
}) {
  const { trigger, change, profiles, profileName, minutes } = props;
  const { profile = "own", part = "unproductive" } = trigger;
  const [profileBox, partBox] = [useId(), useId()];
  const isOne = profile !== "own" && profile !== "company";
  const isHidden = isOne && !profileName;
  // Someone who can only look has nothing to choose from, and still sees which one it is.
  const offered =
    isOne && profiles.every(({ id }) => id !== profile)
      ? [...profiles, { id: profile, name: profileName ?? "A profile you can't see" }]
      : profiles;
  const parts = Object.entries(profileParts).filter(([name]) => name !== "listed" || profile !== "own");
  return (
    <>
      <div className="row" style={{ gap: 12, alignItems: "flex-end" }}>
        <div className="fld" style={{ flex: 1, minWidth: 200 }}>
          <label htmlFor={profileBox}>Productivity profile</label>
          <select
            className="inp"
            id={profileBox}
            value={profile}
            onChange={({ target }) =>
              change(
                { profile: target.value, ...(target.value === "own" && part === "listed" && { part: "unproductive" }) },
                offered.find(({ id }) => id === target.value)?.name ?? null,
              )
            }
          >
            <option value="own">Whichever applies to them</option>
            <option value="company">Whole company</option>
            {offered.map(({ id, name }) => (
              <option key={id} value={id}>
                {name}
              </option>
            ))}
          </select>
        </div>
        <div className="fld" style={{ flex: 1, minWidth: 200 }}>
          <label htmlFor={partBox}>What to watch for</label>
          <select
            className="inp"
            id={partBox}
            value={part}
            onChange={({ target }) => change({ part: target.value as ProfilePart })}
          >
            {parts.map(([name, [label]]) => (
              <option key={name} value={name}>
                {label}
              </option>
            ))}
          </select>
        </div>
        {minutes}
      </div>
      <p className="small muted">{profileParts[part][1]} A change of the profile counts at once.</p>
      {profile !== "own" && !isHidden && (
        <p className="small">
          <Link href={profileAddress(isOne ? profile : null)}>Open the profile</Link>
        </p>
      )}
      <p className="small muted">
        Devices send what was used every few minutes, so this can fire a few minutes later. Telling people works on
        every version of the Windows program. Blocking and asking need a newer one.
      </p>
    </>
  );
}

function Validity({ rule, change }: { rule: RuleWords; change: Change }) {
  const words = useTerms();
  const { valid_mode, valid_until, conditions } = rule;
  const set = (part: Conditions) => change({ conditions: { ...conditions, ...part } });
  const names = conditionNames(words);
  const chosen = names.map(([name]) => name).filter((name) => conditions[name] !== undefined);
  const empty: Conditions = {
    shift: true,
    off_shift: true,
    no_timer: true,
    days: [],
    device_use: [],
    ownership: [],
    app: "",
  };
  return (
    <>
      <div style={{ marginBottom: 12 }}>
        <Segments
          label="How long it is valid"
          options={[
            ["always", "No end date"],
            ["until", "Until a date"],
            ["while", "Only while…"],
          ]}
          chosen={valid_mode}
          choose={(valid_mode) => change({ valid_mode })}
        />
      </div>
      {valid_mode === "until" && (
        <Box
          type="date"
          label="Last day (shows as Expired after it)"
          width={260}
          value={valid_until ?? ""}
          onType={(day) => change({ valid_until: day || null })}
        />
      )}
      {valid_mode === "while" && (
        <>
          <p className="small muted" style={{ marginBottom: 6 }}>
            All ticked conditions must be true at the same time.
          </p>
          <Ticks
            label="Conditions"
            options={names}
            chosen={chosen}
            change={(now) =>
              change({
                conditions: Object.fromEntries(now.map((name) => [name, conditions[name] ?? empty[name]])),
              })
            }
          />
          <div className="stack" style={{ marginTop: 12 }}>
            {conditions.days && (
              <Ticks
                label="Days"
                options={dayNames.map((name, place) => [place + 1, name] as const)}
                chosen={conditions.days}
                change={(days) => set({ days })}
              />
            )}
            {conditions.device_use && (
              <Ticks
                label="Used by"
                options={Object.entries(deviceUses)}
                chosen={conditions.device_use}
                change={(device_use) => set({ device_use })}
              />
            )}
            {conditions.ownership && (
              <Ticks
                label="Device ownership"
                options={Object.entries(ownerships)}
                chosen={conditions.ownership}
                change={(ownership) => set({ ownership })}
              />
            )}
            {conditions.app !== undefined && (
              <Box
                label="App or site that must be open"
                placeholder="Excel"
                width={320}
                most={120}
                value={conditions.app}
                onType={(app) => set({ app })}
              />
            )}
          </div>
        </>
      )}
    </>
  );
}

/** Why an action can't be ticked now. */
function whyNot(name: ActionName, type: RuleType | undefined, { location, channels }: Company) {
  if (name === "loc" && !location)
    // words-ok: snapshots of where the device is
    return "Location snapshots are switched off for the company (Settings › Company Defaults).";
  if (name === "block" && type && type !== "web" && type !== "profile")
    return `Blocking works only with "${ruleTypes.web[0]}" and "${ruleTypes.profile[0]}".`;
  if (name === "ask" && type && type !== "profile") return `This works only with "${ruleTypes.profile[0]}".`;
  if (name.startsWith("push") && !channels.push)
    return "Push notifications are off for the company (Template Master › Channels).";
  if (name.startsWith("email") && !channels.email) return "Email is off for the company (Template Master › Channels).";
  if (name.startsWith("sms") && !channels.sms)
    return "SMS is off for the company. Turn it on in Template Master › Channels.";
}

/** Ticks or unticks one. To block and to ask exclude each other, and about a profile both begin with a trial. */
function ticked(name: ActionName, on: boolean, { type, actions }: RuleWords): Actions {
  const { [name]: _now, ...others } = actions;
  if ((name !== "block" && name !== "ask") || type !== "profile")
    return on ? { ...others, [name]: starts[name] ?? true } : others;
  const { block, ask, trial, ...rest } = others as Actions;
  if (!on) return rest;
  const isTrial = block || ask ? trial : true;
  return { ...rest, [name]: true, ...(isTrial && { trial: true }) };
}

/** A rule that blocks can stop a day's work, so it begins by only listing what it would do. */
function OnTrial(props: { blocks: boolean; actions: Actions; change: (actions: Actions) => void }) {
  const { trial, ...live } = props.actions;
  return (
    <div style={{ flexBasis: "100%", paddingLeft: 28 }}>
      <Segments
        label="Trial"
        options={[
          ["trial", "Try it first"],
          ["live", "For real"],
        ]}
        chosen={trial ? "trial" : "live"}
        choose={(how) => props.change(how === "trial" ? { ...live, trial: true } : live)}
      />
      <p className="small muted" style={{ marginTop: 6 }}>
        {trial
          ? `Nothing is ${props.blocks ? "blocked" : "asked"} and nobody is told. This page then lists what it would have stopped, so you can add what is missing to the profile first.`
          : props.blocks
            ? "An app is asked to close, as with the X of its window, so unsaved work can still be saved. What nobody in the company has used before is asked about first, such as a new version of your billing program."
            : "A window says at once that it isn't on the profile. The person can ask for it to be added, or close it."}{" "}
        Windows&apos; own parts, printing, the sign-in pages of Google, Microsoft and the like, and DayDesk are never
        stopped. Requests wait under Productivity Profiles.
      </p>
    </div>
  );
}

function ActionRow(props: {
  name: ActionName;
  rule: RuleWords;
  number?: string;
  company: Company;
  mayChange: boolean;
  set: (actions: Actions) => void;
  children: ReactNode;
}) {
  const { name, rule, number, company, set } = props;
  const [label, icon] = actionNames[name];
  const now = rule.actions[name];
  const on = now !== undefined;
  const why = whyNot(name, rule.type, company);
  return (
    <div className={["ract", on && "on", why && !on && "dis"].filter(Boolean).join(" ")}>
      <label className="row" style={{ gap: 10, flex: 1, minWidth: 220 }} title={why}>
        <input
          type="checkbox"
          checked={on}
          // What was ticked before can always be taken away, so it stays readable too.
          disabled={Boolean(why) && !on}
          onChange={(event) => set(ticked(name, event.target.checked, rule))}
        />
        <Icon name={icon} size={14} />
        <span>
          <b>{label}</b>
          {interactiveOnly.includes(name) && <small className="subtle"> · Interactive mode only</small>}
          {name === "ask" && <small className="subtle"> · not shown in Background mode</small>}
          {why && (
            <>
              <br />
              <small className="subtle">{why}</small>
            </>
          )}
        </span>
      </label>
      {on && (name === "shots" || name === "rec") && (
        <span className="row nw small">
          for{" "}
          <input
            className="inp mono"
            style={{ width: 64 }}
            aria-label={`${label}, minutes`}
            min={1}
            max={name === "shots" ? 30 : 10}
            {...numberBox({
              value: Number.isNaN(now) ? undefined : (now as number),
              // It stays ticked while the box is empty.
              onType: (minutes = NaN) => set({ ...rule.actions, [name]: minutes }),
            })}
          />{" "}
          min
        </span>
      )}
      {props.children}
      {on && tellSomeone.includes(name) && (
        <p className="small muted" style={{ flexBasis: "100%", paddingLeft: 28 }}>
          Wording:{" "}
          {!number ? (
            "the default rule message, editable in Template Master once saved"
          ) : props.mayChange ? (
            <Link href={`/tpl-rule.${number}`}>edit in Template Master</Link>
          ) : (
            "in Template Master"
          )}
        </p>
      )}
    </div>
  );
}

type Chosen = NonNullable<Actions["push_users"]>;
function Users(props: { chosen: Chosen; offered: Chosen; readOnly: boolean; change: (chosen: Chosen) => void }) {
  const { chosen, offered, change } = props;
  return (
    <>
      {!props.readOnly && (
        <select
          className="inp"
          style={{ width: "auto" }}
          aria-label="Add a user"
          value=""
          onChange={(event) => {
            const one = offered.find(({ id }) => id === event.target.value);
            if (one) change([...chosen, one]);
          }}
        >
          <option value="">+ user</option>
          {offered
            .filter(({ id }) => chosen.every((one) => one.id !== id))
            .map(({ id, name }) => (
              <option key={id} value={id}>
                {name}
              </option>
            ))}
        </select>
      )}
      {chosen.map(({ id, name }) => (
        <span className="sc-chip inc" key={id}>
          {name}
          {!props.readOnly && (
            <button
              type="button"
              aria-label={`Remove ${name}`}
              onClick={() => change(chosen.filter((one) => one.id !== id))}
            >
              <Icon name="close" size={12} />
            </button>
          )}
        </span>
      ))}
    </>
  );
}

/** The rule as one sentence, whom it covers now, and what to know before it is saved. */
function Summary(props: { rule: RuleWords; counted: boolean; tooOld?: string[]; children: ReactNode }) {
  const { rule, counted } = props;
  const { type, trigger, scope, actions } = rule;
  const terms = useTerms();
  const covers = counted && scope.some(({ side }) => side === "include");
  const asked = JSON.stringify([type, trigger, itemsToSend(scope)]);
  const [answer, setAnswer] = useState<{ asked: string; preview?: RulePreview }>();
  useEffect(() => {
    if (!covers) return;
    let late = false;
    const wait = setTimeout(async () => {
      const [type, trigger, scope] = JSON.parse(asked);
      const preview = await previewRule(type, trigger, scope).catch(() => undefined);
      if (!late) setAnswer({ asked, preview });
    }, 250);
    return () => {
      late = true;
      clearTimeout(wait);
    };
  }, [asked, covers]);
  // The last numbers stay while the next are on their way.
  const known = covers ? answer?.preview : undefined;
  const fired = answer?.asked === asked ? known?.would_have_fired : undefined;

  return (
    <div className="card rsum">
      <div className="ch">
        <h2 className="card-title">This rule says</h2>
      </div>
      <div className="cb">
        <p className="rsent" style={{ overflowWrap: "anywhere" }}>
          {sentence(rule, terms)}
        </p>
        {counted && (
          <Facts
            small
            style={{ marginTop: 12 }}
            facts={[
              ["People", covers ? known?.people.toString() : "0", true],
              ["Devices", covers ? known?.devices.toString() : "0", true],
              [
                "Would have fired",
                fired === null && type ? (
                  "Only the device can tell"
                ) : typeof fired === "number" ? (
                  <>
                    <span className="mono">{fired}</span> {fired === 1 ? "time" : "times"} yesterday
                  </>
                ) : undefined,
              ],
            ]}
          />
        )}
        {[...tooOldWords(rule, props.tooOld, known?.too_old), ...(known ? warningsOf(known, actions, type) : [])].map(
          (words) => (
            <Warning key={words}>{words}</Warning>
          ),
        )}
      </div>
      <div className="bf" style={{ display: "flex", gap: 8, padding: "12px 16px", borderTop: "1px solid var(--line)" }}>
        {props.children}
      </div>
    </div>
  );
}

/** What only someone can do who has a name. */
const aboutPeople: RuleType[] = ["late", "priv", "offline", "pattern"];

/** Which devices can't block or ask by profile yet. The names are of the rule as it was saved. */
function tooOldWords(rule: RuleWords, names: string[] = [], many = names.length) {
  if (!holdsBack(rule) || rule.actions.trial || !many) return [];
  const some = names.length === many && many <= 10 ? names.join(", ") : `${many} ${many === 1 ? "device" : "devices"}`;
  return [
    `${some} ${many === 1 ? "has" : "have"} a version of DayDesk that can't do this yet. There the rule only tells, until the program is updated.`,
  ];
}

function warningsOf(known: RulePreview, actions: Actions, type?: RuleType) {
  const { people, shared = 0, background, offline_count: offline, only_selected: some, no_manager } = known;
  // A block that fails is never passed over.
  const fallsBack =
    actions.block &&
    !actions.trial &&
    !actions.email_manager &&
    !actions.push_manager &&
    !actions.push_users &&
    !actions.email_to;
  const tellsManager = actions.email_manager || actions.push_manager || actions.sms_manager || fallsBack;
  return [
    shared > 0 &&
      type &&
      aboutPeople.includes(type) &&
      `This kind of rule is about people. It never fires on ${shared === 1 ? "the shared device" : `the ${shared} shared devices`} here.`,
    background > 0 &&
      (actions.warn || actions.push_employee || actions.ask) &&
      `${background} of ${people} people are in Background mode. They won't see the warning, window or notice.`,
    offline > 0 &&
      `${offline} ${offline === 1 ? "device is" : "devices are"} offline and will get this rule when ${offline === 1 ? "it reconnects" : "they reconnect"}.`,
    some > 0 &&
      `${some} ${some === 1 ? "device" : "devices"} with private accounts: actions run only inside the work account.`,
    fallsBack && "If it can't be blocked, their reporting manager is told at once.",
    tellsManager &&
      no_manager > 0 &&
      `${no_manager} of ${people} people have no reporting manager. Those messages go to the Admins, in the app only.`,
  ].filter((words) => typeof words === "string");
}
