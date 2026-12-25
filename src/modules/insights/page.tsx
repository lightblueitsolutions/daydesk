"use client";

import Link from "next/link";
import type { ReactNode } from "react";
import { Button, ButtonLink } from "@/ui/button";
import { Icon } from "@/ui/icon";
import { Badge } from "@/ui/marks";
import { PageHead, Panel } from "@/ui/page";
import { Pager } from "@/ui/pager";
import { Person } from "@/ui/people";
import { useSaving } from "@/ui/saving";
import { EmptyState } from "@/ui/states";
import { Table } from "@/ui/table";
import { allowApp, disallowApp } from "./actions";
import {
  flagText,
  flagTitle,
  insightsPage,
  reasonWords,
  riskOf,
  scoresOnAPage,
  type Flag,
  type FlagKind,
  type Insights,
  type Panel as PanelName,
  type Score,
} from "./insights";

export const InsightsHead = () => (
  <PageHead
    title="Anomalies and risk"
    description="Flags for review only. Nothing is ever deducted automatically. Scores are shown only to roles with the right."
  />
);

const icons = {
  other_user: "users",
  steady_input: "bolt",
  productivity: "chart",
  off_hours: "clock",
  new_app: "window",
} as const satisfies Record<FlagKind, string>;
const dayPage = ({ number, day }: Flag) => `/person-${number}?day=${day}`;
const colours = { danger: "var(--danger)", warning: "var(--warning)", success: "var(--success)" };

/** What was noticed in the last 7 days, and what it adds up to for each person. */
export function InsightsPage({ flags, totals, people, found, allowed, may_allow, page, today }: Insights & Shown) {
  if (flags.length === 0 && allowed.length === 0) return <EmptyState text="No flags this week." />;
  const of = (...kinds: FlagKind[]) => flags.filter(({ kind }) => kinds.includes(kind));
  const others = of("productivity", "off_hours", "new_app");
  const rest = (panel: PanelName, shown: number) =>
    totals[panel] > shown && (
      <p className="note" style={{ padding: "8px 12px" }}>
        The newest {shown} of {totals[panel]}.
      </p>
    );
  return (
    <div className="stack">
      <div className="grid g3">
        <Panel title="Possible other user" flush>
          <Lines flags={of("other_user")} today={today} />
          {rest("other_user", of("other_user").length)}
          <p className="note" style={{ padding: "8px 12px" }}>
            One-person and multi-user devices only. Needs 30 days of history.
          </p>
        </Panel>
        <Panel title="Suspicious input" flush>
          {of("steady_input").map((flag) => (
            <Steady key={flag.id} flag={flag} today={today} mayAllow={may_allow} />
          ))}
          {of("steady_input").length === 0 && <Nothing />}
          {rest("steady_input", of("steady_input").length)}
          {allowed.length > 0 && <Allowed apps={allowed} />}
        </Panel>
        <Panel title="Other flags" flush>
          <Lines flags={others} today={today} />
          {rest("other", others.length)}
        </Panel>
      </div>
      <Panel title="Risk score per person" flush>
        <Table
          rows={people}
          rowKey={({ number }) => number}
          href={({ number }) => `/person-${number}`}
          empty="Nothing to show."
          columns={[
            { head: "Person", cell: ({ name, title }) => <Person name={name} detail={title ?? undefined} /> },
            { head: "Score", number: true, cell: ({ score }) => score },
            { head: "", about: "Score as a bar", cell: ScoreBar },
            { head: "Main reasons", cell: Reasons },
          ]}
        />
        <Pager page={page} size={scoresOnAPage} total={found} address={(other) => `${insightsPage}?page=${other}`} />
      </Panel>
    </div>
  );
}
type Shown = { page: number; today: string };

const Nothing = () => <div className="empty">No flags.</div>;

function Line({ flag, today }: { flag: Flag; today: string }) {
  return (
    <>
      <span className={`ic ${flag.kind === "other_user" || flag.kind === "steady_input" ? "danger" : "warning"}`}>
        <Icon name={icons[flag.kind]} size={14} />
      </span>
      <div className="bd">
        <b>{flagTitle(flag)}</b>
        <p>{flagText(flag, today)}</p>
      </div>
    </>
  );
}

function Lines({ flags, today }: { flags: Flag[]; today: string }): ReactNode {
  if (flags.length === 0) return <Nothing />;
  return flags.map((flag) => (
    <Link key={flag.id} className="li" href={dayPage(flag)}>
      <Line flag={flag} today={today} />
    </Link>
  ));
}

function Steady({ flag, today, mayAllow }: { flag: Flag; today: string; mayAllow: boolean }) {
  const [saving, save] = useSaving();
  return (
    <>
      <div className="li">
        <Line flag={flag} today={today} />
      </div>
      <div className="row" style={{ padding: "8px 12px" }}>
        {mayAllow && flag.app && (
          <Button
            small
            disabled={saving}
            onClick={() => save(() => allowApp(flag.id), `Allowed: ${flag.app} won't be flagged`)}
          >
            Mark app as allowed
          </Button>
        )}
        <ButtonLink small href={dayPage(flag)}>
          Open timeline
        </ButtonLink>
      </div>
    </>
  );
}

/** Whoever allowed an app by mistake takes it back here. */
function Allowed({ apps }: { apps: Insights["allowed"] }) {
  const [saving, save] = useSaving();
  return (
    <div className="row" style={{ padding: "8px 12px" }}>
      <span className="note">Allowed apps:</span>
      {apps.map(({ id, name }) => (
        <button
          key={id}
          type="button"
          className="chip"
          disabled={saving}
          aria-label={`Flag ${name} again`}
          onClick={() => save(() => disallowApp(id), `${name} will be flagged again`)}
        >
          {name}
          <Icon name="close" size={12} />
        </button>
      ))}
    </div>
  );
}

const ScoreBar = ({ score }: Score) => (
  <div className="bar" style={{ minWidth: 120 }}>
    <span style={{ width: `${score}%`, background: colours[riskOf(score)[0] as keyof typeof colours] }} />
  </div>
);

function Reasons({ score, reasons }: Score) {
  const [kind, word] = riskOf(score);
  return (
    <>
      <span style={{ flex: "none" }}>
        <Badge kind={kind}>{word}</Badge>
      </span>
      {reasons.length > 0 && <span className="reasons">{` ${reasonWords(reasons)}`}</span>}
    </>
  );
}
