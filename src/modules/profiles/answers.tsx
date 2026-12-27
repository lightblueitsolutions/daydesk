import type { ReactNode } from "react";
import { duration } from "@/lib/formats";
import { Icon, type IconName } from "@/ui/icon";
import { allOf, shareOf, verdicts, verdictWords, type Minutes, type Verdict } from "./list";

const parts = [...verdicts, "open"] as const;
const partWords: Record<keyof Minutes, string> = { ...verdictWords, open: "No answer yet" };

/** The colour of an answer. The word always stands beside it. */
export const Dot = ({ of }: { of: keyof Minutes }) => <span className={`pf-dot ${of}`} aria-hidden="true" />;

/** What the three answers mean, above the first list that asks for them. */
export const AboutAnswers = () => (
  <div className="pf-key">
    <span>
      <Dot of="productive" />
      <b>Productive</b> is work here
    </span>
    <span>
      <Dot of="neutral" />
      <b>Neutral</b> is neither, and counts for nothing
    </span>
    <span>
      <Dot of="unproductive" />
      <b>Unproductive</b> is not work here
    </span>
  </div>
);

/** The question "Is it work here?" with its three answers. Pressing the answer that is on takes it off again. */
export function AnswerButtons(props: {
  about: string;
  answer: Verdict | null;
  choose: (verdict: Verdict) => void;
  readOnly?: boolean;
}) {
  return (
    <div className="seg" role="group" aria-label={props.about}>
      {verdicts.map((verdict) => (
        <button
          key={verdict}
          type="button"
          className={verdict === props.answer ? `on ${verdict}` : undefined}
          aria-pressed={verdict === props.answer}
          disabled={props.readOnly}
          onClick={() => props.choose(verdict)}
        >
          {verdictWords[verdict]}
        </button>
      ))}
    </div>
  );
}

export const AnswerRow = (props: {
  icon: IconName;
  name: string;
  about: ReactNode;
  time?: string;
  isOpen?: boolean;
  children: ReactNode;
}) => (
  <div className={props.isOpen ? "pf-row open" : "pf-row"}>
    <Icon name={props.icon} />
    <div>
      <b>{props.name}</b>
      <small>{props.about}</small>
    </div>
    <span className="time">{props.time}</span>
    {props.children}
  </div>
);

/** One bar for all the time. What it shows stands beside it in words. */
export const ShareBar = ({ minutes }: { minutes: Minutes }) => (
  <div className="pf-bar" aria-hidden="true">
    {parts.map(
      (part) =>
        minutes[part] > 0 && (
          <i key={part} className={part} style={{ width: `${(minutes[part] / allOf(minutes)) * 100}%` }} />
        ),
    )}
  </div>
);

export const ShareList = ({ minutes }: { minutes: Minutes }) => (
  <dl className="pf-sums">
    {parts.map((part) => (
      <div key={part}>
        <dt>
          <Dot of={part} />
          {partWords[part]}
        </dt>
        <dd>
          {duration(minutes[part])} · {shareOf(minutes, part)}%
        </dd>
      </div>
    ))}
  </dl>
);
