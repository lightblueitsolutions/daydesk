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

/** A group that is neither good nor bad, so it has no shape beside it. */
export const Neutral = ({ children }: { children: string }) => <span className="badge neutral">{children}</span>;

export function Tag({ children, accent, about }: { children: string; accent?: boolean; about?: string }) {
  return (
    <span className={accent ? "tag accent" : "tag"} title={about}>
      {children}
    </span>
  );
}
