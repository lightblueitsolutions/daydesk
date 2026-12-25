import type { ReactNode } from "react";
import { Button } from "./button";
import { Popup } from "./dialog";
import { StatusMark } from "./marks";

/** One of the numbered blocks of a page where something is put together, such as a rule or a productivity profile. */
export function Block(props: { number: number; title: string; about?: string; children: ReactNode }) {
  return (
    <section className="card rblock">
      <div className="ch">
        <h2 className="card-title">
          <span className="rnum">{props.number}</span>
          {props.title}
        </h2>
        {props.about && <span className="small muted">{props.about}</span>}
      </div>
      <div className="cb">{props.children}</div>
    </section>
  );
}

export const Warning = ({ children }: { children: ReactNode }) => (
  <div className="ban" style={{ marginTop: 8 }}>
    <StatusMark kind="warning" />
    <span className="small">{children}</span>
  </div>
);

/** What still has to be put right, line by line. */
export const CantSave = ({ problems, onClose }: { problems: string[]; onClose: () => void }) => (
  <Popup title="Can't save yet" onClose={onClose}>
    <div className="bb">
      <ul className="small" style={{ margin: 0, paddingLeft: 18 }}>
        {problems.map((problem) => (
          <li key={problem}>{problem}</li>
        ))}
      </ul>
    </div>
    <div className="bf">
      <Button look="main" onClick={onClose}>
        OK
      </Button>
    </div>
  </Popup>
);
