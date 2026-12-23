import Link from "next/link";
import { Fragment, type CSSProperties, type ReactNode } from "react";
import { Icon } from "./icon";

export function PageHead(props: {
  title: ReactNode;
  description?: ReactNode;
  over?: ReactNode;
  back?: { href: string; label: string };
  actions?: ReactNode;
}) {
  return (
    <div className="page-head">
      <div className="sp">
        {props.back && (
          <Link className="back" href={props.back.href}>
            <Icon name="chevron-left" size={14} /> {props.back.label}
          </Link>
        )}
        {props.over && <div className="overline">{props.over}</div>}
        <h1 className="title">{props.title}</h1>
        {props.description && <p className="muted">{props.description}</p>}
      </div>
      <div className="row">{props.actions}</div>
    </div>
  );
}

export function Panel(props: { title: ReactNode; actions?: ReactNode; flush?: boolean; children: ReactNode }) {
  return (
    <section className="card">
      <div className="ch">
        <h2 className="card-title">{props.title}</h2>
        {props.actions}
      </div>
      <div className={props.flush ? "cb flush" : "cb"}>{props.children}</div>
    </section>
  );
}

/** What is known about one thing, line by line. The third part of a fact asks for the font of numbers and codes. */
export function Facts(props: { facts: [string, ReactNode, boolean?][]; small?: boolean; style?: CSSProperties }) {
  const { facts, small, style } = props;
  return (
    <dl className={small ? "kv small" : "kv"} style={style}>
      {facts.map(([name, value, mono], place) => (
        <Fragment key={place}>
          <dt>{name}</dt>
          <dd className={mono ? "mono" : undefined}>{value || "—"}</dd>
        </Fragment>
      ))}
    </dl>
  );
}
