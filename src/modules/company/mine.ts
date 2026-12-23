import "server-only";

import { cache } from "react";
import { asPerson, run } from "@/lib/database/clients";
import { ownWords, type OwnWord } from "@/modules/words/words";

type MyCompany = {
  name: string;
  /** Whether a manager also sees the people who report to their own people. */
  reporting_chain: "whole" | "direct";
  words: OwnWord[];
};

/** The company of the person who is signed in, asked once for a whole page. Empty when they just signed out. */
export const getMyCompany = cache(async (): Promise<MyCompany> => {
  const company = await run<MyCompany | null>(await asPerson(), "my_company");
  return company ?? { name: "", reporting_chain: "whole", words: [] };
});

/** What this company calls things. */
export const getWords = async () => ownWords((await getMyCompany()).words);
