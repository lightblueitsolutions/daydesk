"use client";

import { usePathname } from "next/navigation";
import { createContext, useContext, useEffect } from "react";

export const RecordNameContext = createContext<(record: { path: string; name: string }) => void>(() => {});

/** Puts a record's name in the top bar, for a page whose address doesn't hold it. */
export function RecordName({ name }: { name: string }) {
  const show = useContext(RecordNameContext);
  const path = usePathname();
  useEffect(() => show({ path, name }), [show, path, name]);
  return null;
}
