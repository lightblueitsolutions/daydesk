import type { ReactNode } from "react";

/** A value with a second one under it in small print. One box, so that it stays together in a card on a phone. */
export const TwoLines = ({ first, second }: { first: ReactNode; second?: ReactNode }) =>
  second ? (
    <div className="two">
      {first}
      <div className="small muted">{second}</div>
    </div>
  ) : (
    first
  );

/** 04 Mar 2026 with 14:05 under it, from "04 Mar 2026, 14:05": a table with many moments stays inside its page. */
export function Moment({ words }: { words: string }) {
  const [day, time] = words.split(", ");
  return <TwoLines first={<span className="mono">{day}</span>} second={time && <span className="mono">{time}</span>} />;
}
