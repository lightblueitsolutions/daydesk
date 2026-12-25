"use client";

import { Fragment, useEffect, useState, type ReactNode } from "react";

/** A page that someone leaves stays behind the next one with what was typed in it. An editor begins anew at each visit, so that
 * "New" never shows what was saved or cancelled a moment ago. */
export function Fresh({ children }: { children: ReactNode }) {
  const [visit, next] = useState(0);
  useEffect(() => () => next((visits) => visits + 1), []);
  return <Fragment key={visit}>{children}</Fragment>;
}
