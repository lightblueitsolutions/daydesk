"use client";

import { momentOf } from "@/lib/dates";
import { count, day as dayWords, grouped, shortDay } from "@/lib/formats";
import { useTerms } from "@/modules/words/context";
import { Figures as Strip } from "@/ui/figures";
import { Panel } from "@/ui/page";
import { whatOf } from "./activity";
import type { Figures } from "./data";

type Props = { figures: Figures; timeZone: string };

/** The large numbers: what is connected now, and what was done with it in the last 30 days. */
export function UseFigures(props: Props & { connected: string; note?: string }) {
  const { figures, timeZone, connected, note } = props;
  const words = useTerms();
  const { viewed, changed, stopped, tools, last_used_at: last } = figures;
  return (
    <Strip
      figures={[
        {
          label: "Connected now",
          icon: "link",
          value: connected,
          note: note ?? (last ? `Last used ${momentOf(last, timeZone)}` : "Not used in the last 30 days"),
        },
        {
          label: "Used in 30 days",
          icon: "sparkle",
          value: count(viewed + changed + stopped, "time"),
          note: tools[0] ? `Most used: ${whatOf(tools[0], words)}` : "Counted from the first question",
        },
        { label: "Looked up", icon: "search", value: grouped(viewed), note: "Read, and left as it was" },
        {
          label: "Changed",
          icon: "checkbox",
          value: grouped(changed),
          note: stopped ? `${grouped(stopped)} more refused or didn't work` : "Nothing was refused",
        },
      ]}
    />
  );
}

const kinds = [
  ["viewed", "Looked up", "var(--chart-2)"],
  ["changed", "Changed", "var(--chart-1)"],
  ["stopped", "Refused or didn't work", "var(--data-negative)"],
] as const;

/** Each of the 30 days, and the tools that were used most. Nothing before the first use. */
export function UseCharts({
  figures: { days, tools },
  everyone = false,
}: Pick<Props, "figures"> & { everyone?: boolean }) {
  const words = useTerms();
  if (!tools.length) return null;
  const all = days.map(({ viewed, changed, stopped }) => viewed + changed + stopped);
  const [most, often] = [Math.max(...all), tools[0]!.times];
  const today = days.at(-1)!.day;
  return (
    <div className="split">
      <Panel
        title={everyone ? "Everyone's last 30 days" : "Your last 30 days"}
        actions={<span className="small muted">Most on one day: {grouped(most)}</span>}
      >
        <div className="cols ai-days">
          {days.map((one, place) => (
            <div
              className="c"
              key={one.day}
              role="img"
              title={`${shortDay(one.day, today)}: ${grouped(all[place]!)}`}
              aria-label={`${dayWords(one.day)}: ${kinds.map(([kind, said]) => `${said} ${one[kind]}`).join(", ")}`}
            >
              {kinds.map(([kind, , background]) => (
                <span key={kind} style={{ height: `${(one[kind] / most) * 100}%`, background }} />
              ))}
            </div>
          ))}
        </div>
        <div className="axis ai-axis" aria-hidden="true">
          {[0, 10, 19, 29].map((place) => (
            <span key={place}>{place === 29 ? "Today" : shortDay(days[place]!.day, today)}</span>
          ))}
        </div>
        <div className="legend">
          {kinds.map(([kind, said, background]) => (
            <span key={kind}>
              <i style={{ background }} />
              {said}
            </span>
          ))}
        </div>
      </Panel>
      <Panel title="Used most">
        <div className="hbars">
          {tools.slice(0, 7).map(({ tool, times }) => (
            <div className="hrow" key={tool}>
              <span>{whatOf({ tool }, words)}</span>
              <div className="bar">
                <span style={{ width: `${(times / often) * 100}%`, background: "var(--chart-1)" }} />
              </div>
              <span className="num">{grouped(times)}</span>
            </div>
          ))}
        </div>
      </Panel>
    </div>
  );
}
