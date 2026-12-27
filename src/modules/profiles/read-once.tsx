"use client";

import Link from "next/link";
import { useId } from "react";
import { ruleAddress, ruleWithProfile } from "@/modules/rules/rules";
import type { ScopeItem } from "@/modules/scope/scope";
import { useTerms } from "@/modules/words/context";
import { ButtonLink } from "@/ui/button";
import { Icon } from "@/ui/icon";
import { Panel } from "@/ui/page";
import { Dot } from "./answers";
import { restOf, saidAs, type DraftEntry } from "./draft";
import { named, pickName, picksOn, sinceWords, verdicts, verdictWords, type ProfileRule, type Since } from "./list";

const most = 20;

/** Everything that will be saved, in sentences. */
export function ReadOnce(props: {
  scope: ScopeItem[];
  isCompany: boolean;
  entries: DraftEntry[];
  /** Used there, and nobody has decided about it. */
  open: string[];
  since?: Since;
}) {
  const { scope, isCompany, entries, open, since } = props;
  const words = useTerms();
  const names = (side: ScopeItem["side"]) => picksOn(scope, side).map((item) => pickName(item, words));
  const left = names("exclude");
  const rest = restOf(entries);
  return (
    <Panel title="Read it once">
      <div className="pf-say" style={{ overflowWrap: "anywhere" }}>
        <p>
          {isCompany ? (
            <b>For the whole company, wherever nothing closer has an answer</b>
          ) : (
            <>
              For <b>{named(names("include")) || "nobody yet"}</b>
              {left.length > 0 && `, except ${named(left)}`}
            </>
          )}
          {since && `, ${sinceWords[since][1]}`}:
        </p>
        {verdicts.map((verdict) => (
          <p key={verdict} style={verdict === "productive" ? { marginTop: 8 } : undefined}>
            <Dot of={verdict} />
            <b>{verdictWords[verdict]}:</b> {named(saidAs(entries, verdict), most) || "nothing"}.
          </p>
        ))}
        {rest ? (
          <p>
            <Dot of={rest} />
            <b>Everything else:</b> {verdictWords[rest].toLowerCase()}.
          </p>
        ) : (
          open.length > 0 && (
            <p>
              <Dot of="open" />
              <b>No answer yet:</b> {named(open, most)}. Neutral until someone decides.
            </p>
          )
        )}
      </div>
    </Panel>
  );
}

export const acts = ["count", "tell", "warn", "block"] as const;
export type Act = (typeof acts)[number];
const actWords: Record<Act, [string, string]> = {
  count: ["Nothing. Only count it", "It shows in the reports. Best for the first two weeks."],
  tell: ["Tell me", "You get an alert when it lasts longer than 10 minutes."],
  warn: ["Show a message on the screen", "It says that this isn't work here. They can go on."],
  block: [
    "Block it, as a trial first",
    "You see what would have been blocked, and nothing is. Blocking begins when you switch the trial off in the rule.",
  ],
};
/** The rule that goes with the profile. `me` gets the alert. */
export const ruleFor = (act: Act, profile: string, me: string) => {
  const [name, minutes, actions] = {
    count: ["", 0, {}] as const,
    tell: ["tell me", 10, { push_users: [me] }] as const,
    warn: ["message on the screen", 0, { warn: true }] as const,
    block: ["block", 0, { block: true, trial: true }] as const,
  }[act];
  return act === "count" ? undefined : { name: `${profile.slice(0, 40).trim()}: ${name}`, minutes, actions };
};

export function WhatHappens(props: { act: Act; setAct: (act: Act) => void; background: number }) {
  const group = useId();
  return (
    <Panel title="When something unproductive is opened there" flush>
      {acts.map((act) => (
        <label className="pf-opt" key={act}>
          <input type="radio" name={group} value={act} checked={props.act === act} onChange={() => props.setAct(act)} />
          <span>
            <b>{actWords[act][0]}</b>
            <small>
              {actWords[act][1]}
              {act === "warn" &&
                props.background > 0 &&
                ` ${props.background} of them ${props.background === 1 ? "is" : "are"} in Background mode and won't see it.`}
            </small>
          </span>
        </label>
      ))}
    </Panel>
  );
}

const states = { active: "On", off: "Switched off", expired: "Expired" };
/** What happens there already. A rule has a page of its own. */
export function ItsRules(props: { rules: ProfileRule[]; id: string | null; mayMake: boolean; isMoved: boolean }) {
  return (
    <Panel
      title="When something unproductive is opened there"
      flush
      actions={
        props.mayMake && (
          <ButtonLink small icon="plus" href={ruleWithProfile(props.id)}>
            One more rule
          </ButtonLink>
        )
      }
    >
      {props.rules.map(({ number, name, state }) => (
        <div className="li" key={number}>
          <span className="ic">
            <Icon name="shield" size={14} />
          </span>
          <div className="bd">
            <b>
              <Link className="cover" href={ruleAddress(number)}>
                {name}
              </Link>
            </b>
            <p>{states[state]}</p>
          </div>
        </div>
      ))}
      {props.isMoved && (
        <p className="small muted" style={{ padding: "10px 12px" }}>
          A rule has its own list of whom it watches. Open it if it should cover what you ticked now.
        </p>
      )}
    </Panel>
  );
}
