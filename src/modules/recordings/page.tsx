"use client";

import Link from "next/link";
import { useState } from "react";
import { ExportClip } from "@/modules/export/media-popup";
import { Button, ButtonLink } from "@/ui/button";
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

/** `kept`: "6 months". */
export const RecordingsHead = ({ kept }: { kept: string }) => (
  <PageHead
    title="Recordings"
    description={`Clips saved by a rule or by the Record button in live view. Kept ${kept} (retention). Never contain sound.`}
  />
);

type Props = Clips & {
  page: number;
  today: string;
  /** Whether the reader may open the page of a device. */
  opensDevices: boolean;
  opensRules?: boolean;
  mayExport: boolean;
};

/** Every clip of those whom the reader sees, the newest first. */
export function Recordings({ found, clips, page, today, opensDevices, opensRules, mayExport }: Props) {
  const [open, setOpen] = useState<Clip>();
  const [exporting, setExporting] = useState<Clip>();
  if (!found)
    return (
      <EmptyState text="No recordings yet. Rules or the Record button in live view create them.">
        {opensRules && (
          <ButtonLink small href="/mon-rules">
            Open rules
          </ButtonLink>
        )}
      </EmptyState>
    );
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
              head: "Device",
              cell: ({ device }) =>
                opensDevices ? (
                  <Link className="mono" href={`/device-${device}`}>
                    {device}
                  </Link>
                ) : (
                  <span className="mono">{device}</span>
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
                  <span className="row nw">
                    <Button small icon="play" onClick={() => setOpen(clip)}>
                      Play
                    </Button>
                    {mayExport && (
                      <Button
                        small
                        icon="download"
                        title="Export"
                        aria-label={`Export ${clip.number}`}
                        onClick={() => setExporting(clip)}
                      />
                    )}
                  </span>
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
      {exporting && <ExportClip clip={exporting} onClose={() => setExporting(undefined)} />}
    </>
  );
}
