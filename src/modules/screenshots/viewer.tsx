"use client";

import { unstable_rethrow } from "next/navigation";
import { useEffect, useRef, useState, useTransition } from "react";
import { clockIn } from "@/modules/activity/day";
import { Button } from "@/ui/button";
import { Popup } from "@/ui/dialog";
import { FormPopup, TextField } from "@/ui/form";
import { StatusMark, Tag } from "@/ui/marks";
import { blurShot, openShots } from "./actions";
import { TextOf } from "@/modules/screen-text/text";
import { Picture } from "./picture";
import { barOf, type Shot } from "./shots";

type Props = {
  shots: Shot[];
  first: string;
  /** One after the other, one a second. */
  replay?: boolean;
  timeZone: string;
  mayBlur: boolean;
  /** Whether the reader may read the text on it. */
  mayRead: boolean;
  /** Asks what to export. Without the right for it there is no button. */
  onExport?: () => void;
  onClose: () => void;
};

/** One screenshot at full size, or a whole hour of them one after the other. */
export function Viewer({ first, replay, timeZone, mayBlur, mayRead, onExport, onClose, ...given }: Props) {
  // The hour as it was when this opened: the list below can change with a refresh.
  const [shots] = useState(given.shots);
  const [place, setPlace] = useState(() =>
    Math.max(
      0,
      shots.findIndex(({ id }) => id === first),
    ),
  );
  const [playing, setPlaying] = useState(Boolean(replay));
  const [links, setLinks] = useState<Record<string, string>>({});
  const [problem, setProblem] = useState(false);
  const [tries, setTries] = useState(0);
  const [blurring, setBlurring] = useState(false);
  const [reading, setReading] = useState(false);
  const [, start] = useTransition();
  const shot = shots[place]!;
  const link = links[shot.id];
  const isLast = place === shots.length - 1;
  // Once the links are there, one without a link can't be opened any more.
  const isMissing = problem || (!link && Object.keys(links).length > 0);

  /** The links end after 5 minutes, so they are asked for when the pictures are opened. */
  const load = () =>
    start(async () => {
      try {
        const found = await openShots(replay ? shots.map(({ id }) => id) : [shot.id]);
        start(() => {
          setLinks(found);
          setProblem(!found[shot.id]);
        });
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

  // The next one waits until this one can be seen.
  const [seen, setSeen] = useState<string>();
  useEffect(() => {
    if (!playing || seen !== shot.id) return;
    const timer = setTimeout(() => (isLast ? setPlaying(false) : setPlace((now) => now + 1)), 1000);
    return () => clearTimeout(timer);
  }, [playing, seen, shot.id, isLast]);

  if (blurring)
    return (
      <FormPopup
        title="Blur this screenshot?"
        danger
        saveLabel="Blur"
        save={(typed) => blurShot(shot.id, typed)}
        done="Screenshot blurred · reason saved to the audit trail"
        onSaved={onClose}
        onClose={() => setBlurring(false)}
      >
        <div className="ban danger" style={{ marginBottom: 12 }}>
          <StatusMark kind="danger" />
          <span>Blur cannot be undone. The original is not kept. Nothing is deleted.</span>
        </div>
        <TextField
          name="reason"
          label="Reason (saved to the audit trail)"
          placeholder="For example: bank password visible"
          maxLength={300}
        />
      </FormPopup>
    );

  return (
    <Popup
      wide
      title={`Screenshot · ${clockIn(shot.at, timeZone)}`}
      note={[shot.device, shot.app].filter(Boolean).join(" · ")}
      onClose={onClose}
    >
      <div className="bb">
        <Picture
          // A link that is asked for again within the same second is the same link.
          key={`${shot.id} ${tries}`}
          whole
          bar={barOf(shot)}
          blurred={shot.blurred}
          link={link ?? undefined}
          note={isMissing ? "Couldn't load this picture." : link ? undefined : "Loading…"}
          onShown={() => setSeen(shot.id)}
          onFailed={() => {
            setPlaying(false);
            setProblem(true);
          }}
        />
        <div className="row" style={{ marginTop: 12 }}>
          <Tag>{`Screen ${shot.screen}`}</Tag>
          <Tag>{shot.device}</Tag>
          {replay && (
            <span className="small muted" aria-live="off">
              {place + 1} of {shots.length}
            </span>
          )}
        </div>
        {reading && !playing && <TextOf key={shot.id} of={{ kind: "screenshot", id: shot.id }} />}
      </div>
      <div className="bf">
        {mayBlur && !shot.blurred && !playing && link && !isMissing && (
          <Button look="danger" icon="eye-off" onClick={() => setBlurring(true)}>
            Blur this screenshot
          </Button>
        )}
        {mayRead && !playing && !reading && (
          <Button icon="search" onClick={() => setReading(true)}>
            Screen text
          </Button>
        )}
        <span className="sp" />
        {isMissing && (
          <Button
            icon="refresh"
            onClick={() => {
              setProblem(false);
              setLinks({});
              setTries(tries + 1);
              load();
            }}
          >
            Try again
          </Button>
        )}
        {replay && !isMissing && (
          <Button
            icon={playing ? "pause" : "play"}
            onClick={() => {
              if (!playing && isLast) setPlace(0);
              setPlaying(!playing);
            }}
          >
            {playing ? "Pause" : isLast ? "Play again" : "Play"}
          </Button>
        )}
        {onExport && !playing && (
          <Button icon="download" onClick={onExport}>
            Export
          </Button>
        )}
        <Button look="main" onClick={onClose}>
          Close
        </Button>
      </div>
    </Popup>
  );
}
