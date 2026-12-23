"use client";

import * as Sentry from "@sentry/nextjs";
import { useEffect, type ReactNode } from "react";
import { Button } from "./button";
import { Icon } from "./icon";
import { StatusMark } from "./marks";

const block = (width: string | number, height: number, marginBottom?: number) => (
  <div className="sk" style={{ width, height, marginBottom }} />
);

/** Grey blocks in the shape of what is coming. */
export function LoadingState() {
  return (
    <>
      <div className="stack">
        <div className="kpis" aria-hidden="true">
          {[1, 2, 3, 4].map((tile) => (
            <div className="kpi" key={tile}>
              {block("40%", 10, 12)}
              {block("60%", 22, 8)}
              {block("80%", 10)}
            </div>
          ))}
        </div>
        <div className="card" aria-hidden="true">
          <div className="ch">{block(140, 12)}</div>
          <div className="cb">
            {[1, 2, 3, 4, 5, 6].map((row) => (
              <div className="sk-row" key={row}>
                {block(26, 26)}
                <div className="sk" style={{ flex: 1, height: 12, maxWidth: `${40 + ((row * 13) % 50)}%` }} />
                {block(60, 12)}
              </div>
            ))}
          </div>
        </div>
      </div>
      <p className="note" style={{ marginTop: 8 }} role="status">
        Loading…
      </p>
    </>
  );
}

/** One line saying what is missing, and the one button that fixes it, if there is one. */
export function EmptyState({ text, children }: { text: ReactNode; children?: ReactNode }) {
  return (
    <div className="card">
      <div className="empty">
        <Icon name="layers" size={20} />
        <p style={{ margin: "8px 0 12px" }}>{text}</p>
        {children}
      </div>
    </div>
  );
}

/** Give it to an error.tsx file. An error that began on the server has a digest and is already reported. */
export function ErrorState(props: { text?: string; error?: unknown; retry: () => void }) {
  const { error } = props;
  useEffect(() => {
    if (error && !(typeof error === "object" && "digest" in error)) Sentry.captureException(error);
  }, [error]);
  return (
    <div className="ban danger" role="alert">
      <StatusMark kind="danger" />
      <span className="sp">
        <b>{props.text ?? "Couldn't load this page."}</b> We&apos;ve logged it for support.
      </span>
      <Button small icon="refresh" onClick={props.retry}>
        Try again
      </Button>
    </div>
  );
}
