export function initials(name: string) {
  return name
    .split(/\s+/)
    .slice(0, 2)
    .map((word) => [...word][0] ?? "")
    .join("");
}

export function Avatar({ name }: { name: string }) {
  return (
    <span className="av" aria-hidden="true">
      {initials(name)}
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
