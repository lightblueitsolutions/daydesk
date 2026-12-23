import { clock, hoursShown, placeOf, verdictWords, type DayMark, type PersonDay, type Slot } from "./day";

const kinds: Record<Slot["kind"], [string, string]> = {
  productive: ["ok", verdictWords.productive],
  neutral: ["neu", verdictWords.neutral],
  unproductive: ["neg", verdictWords.unproductive],
  idle: ["warn", "Idle"],
  break: ["warn", "Break"],
  private: ["alt", "Private time"],
  locked: ["gap", "Not captured"],
};

export const Axis = ({ labels }: { labels: string[] }) => (
  <div className="axis" aria-hidden="true">
    {labels.map((label) => (
      <span key={label}>{label}</span>
    ))}
  </div>
);

/** A day in pieces of 10 minutes. Each says its time, what it was and on which PC when the pointer rests on it. */
export function DayBar(props: {
  slots: Slot[];
  begins: number;
  label: string;
  large?: boolean;
  now?: number;
  marks?: DayMark[];
}) {
  const { slots, large, now, marks = [] } = props;
  const { from, to } = hoursShown(slots, marks, props.begins);
  const place = (minute: number) => (placeOf(minute, from) / ((to - from) * 60)) * 100;
  const pieces = Array.from({ length: (to - from) * 6 }, (_, piece) => {
    const minute = (from * 60 + piece * 10) % 1440;
    const slot = slots.find((one) => one.minute === minute);
    const [look, words] = kinds[slot?.kind ?? "locked"];
    return { minute, look, title: [`${clock(minute)} ${words}`, slot?.pc].filter(Boolean).join(" · ") };
  });
  return (
    <div className={large ? "sbar lg" : "sbar"} role="img" aria-label={props.label}>
      {pieces.map(({ minute, look, title }) => (
        <span key={minute} className={look} style={{ width: `${(100 / pieces.length).toFixed(3)}%` }} title={title} />
      ))}
      {marks.map(({ minute, words }, one) => (
        <i
          key={one}
          className="pin"
          style={{ left: `${place(minute).toFixed(2)}%` }}
          title={`${clock(minute)} ${words}`}
        />
      ))}
      {now !== undefined && place(now) <= 100 && <i className="now" style={{ left: `${place(now).toFixed(2)}%` }} />}
    </div>
  );
}

/** Which PC was used, for someone with more than one: the first is grey and the others are dark. */
export function PcBar(props: { slots: Slot[]; begins: number; first: string; marks: DayMark[] }) {
  const { slots, first } = props;
  const { from, to } = hoursShown(slots, props.marks, props.begins);
  const width = `${(100 / ((to - from) * 6)).toFixed(3)}%`;
  return (
    <div className="sbar" role="img" aria-label="Which PC was used">
      {Array.from({ length: (to - from) * 6 }, (_, piece) => {
        const minute = (from * 60 + piece * 10) % 1440;
        const pc = slots.find((one) => one.minute === minute)?.pc;
        const look = !pc ? "gap" : pc === first ? "neu" : "alt";
        return (
          <span key={minute} className={look} style={{ width }} title={`${clock(minute)} ${pc ?? "Not captured"}`} />
        );
      })}
    </div>
  );
}

const legend = [
  ["ok", "Productive"],
  ["neu", "Neutral"],
  ["neg", "Unproductive"],
  ["warn", "Idle or break"],
  ["alt", "Private time"],
  ["gap", "Not captured"],
];
export const Legend = () => (
  <div className="legend">
    {legend.map(([look, words]) => (
      <span key={look}>
        <i className={`lg-${look}`} />
        {words}
      </span>
    ))}
  </div>
);

/** How many key presses or clicks there were in each hour. */
export function HourColumns({ day, count }: { day: PersonDay; count: "keys" | "clicks" }) {
  const { from, to } = hoursShown(day.slots, [], day.begins);
  // The column of 23:00 has its place too, as in the bar's last label.
  const hours = Array.from({ length: Math.min(24, to - from + 1) }, (_, n) => (from + n) % 24);
  const counted = hours.map((hour) => day.hours.find((one) => one.hour === hour)?.[count] ?? 0);
  const most = Math.max(1, ...counted);
  const named = count === "keys" ? "key presses" : "clicks";
  return (
    <>
      <div className="cols">
        {hours.map((hour, place) => (
          <div
            className="c"
            key={hour}
            role="img"
            title={String(counted[place])}
            aria-label={`${clock(hour * 60)}, ${counted[place]} ${named}`}
          >
            <span
              style={{
                height: `${((counted[place]! / most) * 100).toFixed(1)}%`,
                background: `var(--chart-${count === "keys" ? 1 : 2})`,
              }}
            />
          </div>
        ))}
      </div>
      <div className="colx" aria-hidden="true">
        {hours.map((hour) => (
          <span key={hour}>{String(hour).padStart(2, "0")}</span>
        ))}
      </div>
    </>
  );
}
