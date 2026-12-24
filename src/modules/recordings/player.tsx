"use client";

import { unstable_rethrow } from "next/navigation";
import { useEffect, useRef, useState, useTransition, type ReactNode } from "react";
import { Button } from "@/ui/button";
import { Popup } from "@/ui/dialog";
import { openClip } from "./actions";
import { lengthWords, placeWords, whenWords, type Clip } from "./clips";

/** A little under the 5 minutes that a link works. */
const LINK_WORKS = 280_000;

type Props = {
  clip: Clip;
  today: string;
  onClose: () => void;
  /** Stands under the clip. */
  children?: ReactNode;
};

/** One clip. It never has sound. */
export function Player({ clip, today, onClose, children }: Props) {
  const video = useRef<HTMLVideoElement>(null);
  const [link, setLink] = useState<string | null>();
  const [problem, setProblem] = useState(false);
  const [playing, setPlaying] = useState(false);
  const [place, setPlace] = useState(0);
  const [, start] = useTransition();
  const since = useRef(0);
  // Where to go on when the video gets a new link.
  const wasAt = useRef({ place: 0, plays: true });
  const length = clip.seconds ?? 0;

  const load = () =>
    start(async () => {
      try {
        const found = await openClip(clip.id);
        since.current = Date.now();
        start(() => setLink(found));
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

  const failed = () => {
    // A long clip is still being fetched when its link ends. It goes on with a new one.
    if (Date.now() - since.current > LINK_WORKS) {
      wasAt.current = { place, plays: playing };
      load();
    } else {
      setPlaying(false);
      setProblem(true);
    }
  };
  const note = problem
    ? "Couldn't load this recording."
    : link === null
      ? "Recordings aren't shown on preview links."
      : !link && "Loading…";

  return (
    <Popup
      wide
      title={`Recording ${clip.number}`}
      note={[clip.device, whenWords(clip, today), lengthWords(length)].join(" · ")}
      onClose={onClose}
    >
      <div className="bb">
        <div className="stage">
          {note ? (
            <div className="shot">
              <div className="sh-body">
                <div className="sh-msg">{note}</div>
              </div>
            </div>
          ) : (
            <video
              ref={video}
              src={link!}
              muted
              playsInline
              aria-label={`Recording ${clip.number}`}
              onLoadedMetadata={({ currentTarget }) => {
                currentTarget.currentTime = wasAt.current.place;
                if (wasAt.current.plays) void currentTarget.play().catch(() => {});
              }}
              onTimeUpdate={({ currentTarget }) => setPlace(currentTarget.currentTime)}
              onPlay={() => setPlaying(true)}
              onPause={() => setPlaying(false)}
              onError={failed}
            />
          )}
        </div>
        <div className="row" style={{ marginTop: 10 }}>
          <Button
            small
            icon={playing ? "pause" : "play"}
            title={playing ? "Pause" : "Play"}
            aria-label={playing ? "Pause" : "Play"}
            disabled={Boolean(note)}
            onClick={() => (playing ? video.current?.pause() : void video.current?.play().catch(() => {}))}
          />
          <div className="seek">
            <div className="bar">
              <span
                style={{ width: `${Math.min(100, (place / Math.max(1, length)) * 100)}%`, background: "var(--accent)" }}
              />
            </div>
            <input
              type="range"
              aria-label="Place in the recording"
              aria-valuetext={placeWords(place)}
              min={0}
              max={length}
              step={1}
              value={Math.floor(place)}
              disabled={Boolean(note)}
              onChange={({ target }) => {
                setPlace(Number(target.value));
                if (video.current) video.current.currentTime = Number(target.value);
              }}
            />
          </div>
          <span className="ts">
            {placeWords(place)} / {lengthWords(length)}
          </span>
        </div>
        {children}
      </div>
      <div className="bf">
        <span className="sp" />
        {problem && (
          <Button
            icon="refresh"
            onClick={() => {
              wasAt.current = { place, plays: true };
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
