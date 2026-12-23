import { StatusMark, type Mark } from "./marks";

export function initials(name: string) {
  return name
    .split(/\s+/)
    .slice(0, 2)
    .map((word) => [...word][0] ?? "")
    .join("");
}

/** The mark in its corner needs its word beside it. */
export function Avatar({ name, mark }: { name: string; mark?: Mark }) {
  return (
    <span className="av" aria-hidden="true">
      {initials(name)}
      {mark && <StatusMark kind={mark} />}
    </span>
  );
}

export function Person({ name, detail }: { name: string; detail?: string }) {
  return (
    <span className="who">
      <Avatar name={name} />
      <span>
        <b>{name}</b>
        {detail && <small>{detail}</small>}
      </span>
    </span>
  );
}
