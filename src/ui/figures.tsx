import type { ReactNode } from "react";
import { Icon, type IconName } from "./icon";
import { StatusMark, type Mark } from "./marks";

export type Figure = { label: string; value: string | number; note?: ReactNode } & (
  { mark: Mark } | { icon: IconName }
);

/** The large numbers at the top of a page. */
export const Figures = ({ figures }: { figures: Figure[] }) => (
  <div className="kpis" style={{ gridTemplateColumns: `repeat(${Math.min(figures.length, 4)},minmax(0,1fr))` }}>
    {figures.map((figure) => (
      <div className="kpi" key={figure.label}>
        <div className="label">
          {"mark" in figure ? <StatusMark kind={figure.mark} /> : <Icon name={figure.icon} size={14} />}
          {figure.label}
        </div>
        <div className="metric">{figure.value}</div>
        <div className="small">{figure.note}</div>
      </div>
    ))}
  </div>
);
