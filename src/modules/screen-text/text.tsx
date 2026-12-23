"use client";

import { unstable_rethrow } from "next/navigation";
import { useEffect, useRef, useState, useTransition } from "react";
import { Button } from "@/ui/button";
import { readText } from "./actions";
import { notAvailable, piecesOf, type Hit, type ScreenText } from "./found";

/** A text with the words that were searched for marked in it. */
export const Marked = ({ text, words }: { text: string; words: string }) =>
  piecesOf(text, words).map((piece, place) => (place % 2 ? <b key={place}>{piece}</b> : piece));

type Props = {
  of: Pick<Hit, "kind" | "id">;
  /** What was searched for. */
  words?: string;
  onRead?: (found: ScreenText | null) => void;
};

/** What was read on one screenshot or clip. Give it a key of its own for each. */
export function TextOf({ of, words = "", onRead }: Props) {
  const [found, setFound] = useState<ScreenText | null>();
  const [problem, setProblem] = useState(false);
  const [, start] = useTransition();
  const load = () =>
    start(async () => {
      try {
        const read = await readText(of.kind, of.id);
        start(() => setFound(read));
        onRead?.(read);
      } catch (error) {
        unstable_rethrow(error);
        start(() => setProblem(true));
      }
    });
  const asked = useRef(false);
  useEffect(() => {
    if (asked.current) return;
    asked.current = true;
    load();
  });

  return (
    <section style={{ marginTop: 12 }} aria-label="Screen text">
      <h3 className="overline">Screen text</h3>
      {problem ? (
        <p className="row small">
          Couldn&apos;t load the text.
          <Button
            small
            icon="refresh"
            onClick={() => {
              setProblem(false);
              load();
            }}
          >
            Try again
          </Button>
        </p>
      ) : found === undefined ? (
        <p className="small muted" role="status">
          Loading…
        </p>
      ) : found?.text ? (
        <p className="small said" tabIndex={0} style={{ maxHeight: 200, overflowY: "auto" }}>
          <Marked text={found.text} words={words} />
        </p>
      ) : (
        <p className="small muted">
          {found?.text === "" ? `There is no text on this ${of.kind}.` : notAvailable[of.kind]}
        </p>
      )}
    </section>
  );
}
