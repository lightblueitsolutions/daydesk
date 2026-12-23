/** Status is always a shape, a colour and a word together. */
export type Mark = "success" | "warning" | "danger" | "offline";

export function StatusMark({ kind }: { kind: Mark }) {
  return <i className={`mk ${kind}`} aria-hidden="true" />;
}

export function Badge({ kind, children }: { kind: Mark; children: string }) {
  return (
    <span className={`badge ${kind}`}>
      <StatusMark kind={kind} />
      {children}
    </span>
  );
}

export function Tag({ accent, children }: { accent?: boolean; children: string }) {
  return <span className={accent ? "tag accent" : "tag"}>{children}</span>;
}
