"use client";

import Form from "next/form";
import Link from "next/link";
import { useState } from "react";
import { whenWords } from "@/modules/recordings/clips";
import { Button } from "@/ui/button";
import { PageHead, Panel } from "@/ui/page";
import { Pager } from "@/ui/pager";
import { EmptyState } from "@/ui/states";
import { Table } from "@/ui/table";
import { hitsOnAPage, inOneLine, mostHits, screenTextPage, searchAddress, type Found, type Hit } from "./found";
import { Opened } from "./opened";
import { Marked } from "./text";

export const ScreenTextHead = () => (
  <PageHead
    title="Screen text"
    description="Text read from screenshots and recordings, so you can search them and rules can fire on words."
  />
);

export const SearchBox = ({ words }: { words: string }) => (
  <Form action={screenTextPage} className="row">
    <input
      key={words}
      className="inp"
      style={{ maxWidth: 360 }}
      type="search"
      name="q"
      defaultValue={words}
      maxLength={200}
      placeholder="Search screen text"
      aria-label="Search screen text"
      autoComplete="off"
    />
    <Button look="main" icon="search" type="submit">
      Search
    </Button>
  </Form>
);

type Props = Found & {
  words: string;
  page: number;
  today: string;
  /** The reader's. */
  timeZone: string;
  /** What else the reader may open. */
  opens: { devices: boolean; screenshots: boolean; recordings: boolean };
};

/** Where the words stand, the newest first. */
export function Results({ found, more, back_to, hits, words, page, today, timeZone, opens }: Props) {
  const [open, setOpen] = useState<Hit>();
  const lookedTo = back_to && (
    <p className="small muted">
      Looked back to {whenWords({ at: back_to, time_zone: timeZone }, today)} only, because so many screens have these
      words. A rarer word looks further.
    </p>
  );
  if (!found) return <EmptyState text="No screen text matches.">{lookedTo}</EmptyState>;
  return (
    <>
      <Panel
        title={`Results for "${words}"`}
        flush
        actions={more && <span className="small muted">The newest {mostHits}</span>}
      >
        <Table
          rows={hits}
          rowKey={({ kind, id }) => `${kind} ${id}`}
          onOpen={setOpen}
          empty="Nothing to show."
          columns={[
            { head: "When", cell: (hit) => <span className="mono">{whenWords(hit, today)}</span> },
            { head: "Person", cell: ({ person }) => person ?? "—" },
            {
              head: "Device",
              cell: ({ device }) =>
                opens.devices ? (
                  <Link className="mono" href={`/device-${device}`}>
                    {device}
                  </Link>
                ) : (
                  <span className="mono">{device}</span>
                ),
            },
            { head: "Text found", wrap: true, cell: (hit) => <Marked text={inOneLine(hit)} words={words} /> },
          ]}
        />
        <Pager page={page} size={hitsOnAPage} total={found} address={(other) => searchAddress(words, other)} />
      </Panel>
      {lookedTo}
      {open && (
        <Opened
          key={open.id}
          hit={open}
          words={words}
          today={today}
          sees={open.kind === "screenshot" ? opens.screenshots : opens.recordings}
          onClose={() => setOpen(undefined)}
        />
      )}
    </>
  );
}
