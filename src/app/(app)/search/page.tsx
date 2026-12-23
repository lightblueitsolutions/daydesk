import type { Metadata } from "next";
import { Suspense } from "react";
import { getMe } from "@/modules/me/data";
import { search } from "@/modules/search/data";
import { Results, SearchHead } from "@/modules/search/results";
import { LoadingState } from "@/ui/states";

export const metadata: Metadata = { title: "Search" };
export const instant = false;

type Props = { searchParams: Promise<{ q?: string | string[] }> };

/** What Enter in the box at the top opens. */
export default async function SearchPage({ searchParams }: Props) {
  const [me, asked] = await Promise.all([getMe(), searchParams]);
  const words = String(asked.q ?? "").trim();
  return (
    <Suspense
      key={words}
      fallback={
        <>
          <SearchHead words={words} />
          <LoadingState />
        </>
      }
    >
      <Found words={words} rights={me.rights} />
    </Suspense>
  );
}

async function Found({ words, rights }: { words: string; rights: string[] }) {
  const results = await search(words);
  return (
    <>
      <SearchHead words={words} results={results} />
      <Results results={results} rights={rights} />
    </>
  );
}
