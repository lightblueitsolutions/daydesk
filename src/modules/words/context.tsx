"use client";

import { createContext, useContext, type ReactNode } from "react";
import { productWords, type Words } from "./words";

const Customers = createContext<Words>(productWords);

export function WordsProvider({ words, children }: { words: Words; children: ReactNode }) {
  return <Customers value={words}>{children}</Customers>;
}

/** What this customer calls things, for a part that runs in the browser. */
export const useTerms = () => useContext(Customers);
