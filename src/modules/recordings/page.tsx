"use client";

import Link from "next/link";
import { useState } from "react";
import { Button } from "@/ui/button";
import { Badge, Tag } from "@/ui/marks";
import { PageHead, Panel } from "@/ui/page";
import { Pager } from "@/ui/pager";
import { EmptyState } from "@/ui/states";
import { Table } from "@/ui/table";
import {
  clipsOnAPage,
  failedWords,
  lengthWords,
  onItsWay,
  recordingsPage,
  whenWords,
  whyWords,
  type Clip,
  type Clips,
} from "./clips";
import { Player } from "./player";

export const RecordingsHead = () => (
  <PageHead
    title="Recordings"
    description="Clips saved by a rule or by the Record button in live view. Kept 6 months (retention). Never contain sound."
  />
);

type Props = Clips & {
  page: number;
  today: string;
  /** Whether the reader may open the page of a PC. */
  opensPcs: boolean;
};

/** Every clip of those whom the reader sees, the newest first. */
export function Recordings({ found, clips, page, today, opensPcs }: Props) {
  const [open, setOpen] = useState<Clip>();
  if (!found) return <EmptyState text="No recordings yet. Rules or the Record button in live view create them." />;
  return (
    <>
      <Panel title="Recordings" flush>
        <Table
          rows={clips}
          rowKey={({ id }) => id}
          empty="Nothing to show."
          columns={[
            { head: "Clip", cell: ({ number }) => <span className="mono">{number}</span> },
            { head: "When", cell: (clip) => <span className="mono">{whenWords(clip, today)}</span> },
            {
              head: "PC",
              cell: ({ pc }) =>
                opensPcs ? (
                  <Link className="mono" href={`/pc-${pc}`}>
                    {pc}
                  </Link>
                ) : (
                  <span className="mono">{pc}</span>
                ),
            },
            { head: "Person", cell: ({ person }) => person ?? "—" },
            { head: "Length", number: true, cell: ({ seconds }) => (seconds ? lengthWords(seconds) : "—") },
            { head: "Why", cell: ({ reason }) => whyWords[reason] },
            { head: "Recorded by", cell: ({ by }) => by ?? "Rule" },
            {
              head: "",
              cell: (clip) =>
                clip.state === "saved" ? (
                  <Button small icon="play" onClick={() => setOpen(clip)}>
                    Play
                  </Button>
                ) : clip.state === "failed" ? (
                  <Badge kind="danger">{failedWords(clip)}</Badge>
                ) : (
                  <Tag>{onItsWay[clip.state]}</Tag>
                ),
            },
          ]}
        />
        <Pager page={page} size={clipsOnAPage} total={found} address={(other) => `${recordingsPage}?page=${other}`} />
      </Panel>
      {open && <Player key={open.id} clip={open} today={today} onClose={() => setOpen(undefined)} />}
    </>
  );
}
