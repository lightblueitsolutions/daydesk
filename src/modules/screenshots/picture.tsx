"use client";

import { useState, type ReactNode } from "react";

/** A picture in the frame of a window, with what was in front on its bar. */
export function Picture(props: {
  bar: string;
  time?: string;
  blurred?: boolean;
  link?: string | null;
  /** In the place of the picture. */
  note?: ReactNode;
  whole?: boolean;
  /** What the picture is, for someone who can't see it. */
  alt?: string;
  onShown?: () => void;
  onFailed?: () => void;
}) {
  const [failed, setFailed] = useState<string>();
  const { link } = props;
  const note =
    props.note ??
    (link === null
      ? "Pictures aren't shown on preview links."
      : link === failed
        ? "Couldn't load this picture."
        : null);
  return (
    <div className={props.blurred ? "shot blur" : "shot"}>
      <div className="sh-bar">
        <i />
        <i />
        <i />
        <span>{props.bar}</span>
      </div>
      <div className="sh-body">
        {note || !link ? (
          <div className="sh-msg">{note}</div>
        ) : (
          // Not next/image, which would fetch the private picture through the site and keep a copy.
          // eslint-disable-next-line @next/next/no-img-element
          <img
            src={link}
            alt={props.alt ?? "Screenshot"}
            loading={props.whole ? "eager" : "lazy"}
            className={props.whole ? "whole" : undefined}
            onLoad={props.onShown}
            onError={() => {
              setFailed(link);
              props.onFailed?.();
            }}
          />
        )}
      </div>
      {props.time && <span className="sh-t">{props.time}</span>}
    </div>
  );
}
