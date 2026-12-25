"use client";

import { Fragment, useLayoutEffect, useRef, useState, type ReactNode } from "react";

/** A page that someone leaves stays behind the next one with what was typed in it. An editor begins anew at each visit, with what is
 * saved by then. So it never shows a draft of a moment ago, and never puts back what someone else changed meanwhile. */
export function Fresh({ children }: { children: ReactNode }) {
  const [visit, next] = useState(0);
  const left = useRef(false);
  // Runs when the page is shown again, before anyone sees it.
  useLayoutEffect(() => {
    if (left.current) next((visits) => visits + 1);
    left.current = false;
    return () => {
      left.current = true;
    };
  }, []);
  return <Fragment key={visit}>{children}</Fragment>;
}
