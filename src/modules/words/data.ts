import "server-only";

import { cache } from "react";
import { asPerson, read } from "@/lib/database/clients";
import { ownWords, type OwnWord } from "./words";

export const getOwnWords = cache(async () =>
  read<OwnWord[]>((await asPerson()).from("terminology").select("word, singular, plural")),
);

/** What this customer calls things, asked once for a whole page. */
export const getWords = async () => ownWords(await getOwnWords());
