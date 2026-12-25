"use client";

import { unstable_rethrow } from "next/navigation";
import { useEffect, useRef, useState, useTransition } from "react";
import { lengthWords, whenWords } from "@/modules/recordings/clips";
import { Player } from "@/modules/recordings/player";
import { openShots } from "@/modules/screenshots/actions";
import { Picture } from "@/modules/screenshots/picture";
import { Button } from "@/ui/button";
import { Popup } from "@/ui/dialog";
import { Tag } from "@/ui/marks";
import type { Hit, ScreenText } from "./found";
import { TextOf } from "./text";

type Props = {
  hit: Hit;
  words: string;
  today: string;
  /** Whether the reader has the right to this picture or clip itself. */
  sees: boolean;
  onClose: () => void;
};

/** One result: the screenshot or the clip, and all the text on it with the words marked. */
export function Opened(props: Props) {
  const { hit, words, today, sees, onClose } = props;
  const text = <TextOf of={hit} words={words} />;
  if (hit.kind === "screenshot") return <Shot {...props} />;
  if (sees) {
    const clip = {
      ...hit,
      number: hit.number!,
      state: "saved",
      device_offline: false,
      reason: "rule",
      by: null,
    } as const;
    return (
      <Player clip={clip} today={today} onClose={onClose}>
        {text}
      </Player>
    );
  }
  return (
    <Popup
      wide
      title={`Recording ${hit.number}`}
      note={[hit.device, whenWords(hit, today), lengthWords(hit.seconds ?? 0)].join(" · ")}
      onClose={onClose}
    >
      <div className="bb">
        <p className="small muted">Your role can&apos;t open recordings, only the text that was read on them.</p>
        {text}
      </div>
      <Foot onClose={onClose} />
    </Popup>
  );
}

const Foot = ({ onClose }: { onClose: () => void }) => (
  <div className="bf">
    <span className="sp" />
    <Button look="main" onClick={onClose}>
      Close
    </Button>
  </div>
);

function Shot({ hit, words, today, sees, onClose }: Props) {
  const [link, setLink] = useState<string>();
  const [about, setAbout] = useState<ScreenText | null>();
  const [problem, setProblem] = useState(false);
  const [, start] = useTransition();
  const load = () =>
    start(async () => {
      try {
        const found = (await openShots([hit.id]))[hit.id];
        start(() => {
          setLink(found);
          setProblem(!found);
        });
      } catch (error) {
        unstable_rethrow(error);
        start(() => setProblem(true));
      }
    });
  const asked = useRef(false);
  useEffect(() => {
    if (asked.current || !sees) return;
    asked.current = true;
    load();
  });

  return (
    <Popup
      wide
      title={`Screenshot · ${whenWords(hit, today)}`}
      note={[hit.person, hit.device].filter(Boolean).join(" · ")}
      onClose={onClose}
    >
      <div className="bb">
        {sees ? (
          <Picture
            whole
            bar={about?.app ?? hit.device}
            link={link}
            note={problem ? "Couldn't load this picture." : link ? undefined : "Loading…"}
            onFailed={() => setProblem(true)}
          />
        ) : (
          <p className="small muted">Your role can&apos;t open screenshots, only the text that was read on them.</p>
        )}
        {about?.screen && (
          <div className="row" style={{ marginTop: 12 }}>
            <Tag>{`Screen ${about.screen}`}</Tag>
            <Tag>{hit.device}</Tag>
          </div>
        )}
        <TextOf of={hit} words={words} onRead={setAbout} />
      </div>
      <div className="bf">
        <span className="sp" />
        {problem && (
          <Button
            icon="refresh"
            onClick={() => {
              setProblem(false);
              setLink(undefined);
              load();
            }}
          >
            Try again
          </Button>
        )}
        <Button look="main" onClick={onClose}>
          Close
        </Button>
      </div>
    </Popup>
  );
}
