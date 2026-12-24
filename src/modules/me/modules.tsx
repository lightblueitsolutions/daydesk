"use client";

import { createContext, useContext, type ReactNode } from "react";

/** Which modules the company has bought. A person sees one when their role allows it too. */
export type Modules = { monitoring: boolean; work: boolean };

const Bought = createContext<Modules>({ monitoring: true, work: true });

export function ModulesProvider({ modules, children }: { modules: Modules; children: ReactNode }) {
  return <Bought value={modules}>{children}</Bought>;
}

/** What the company has, for a part that runs in the browser. */
export const useModules = () => useContext(Bought);
