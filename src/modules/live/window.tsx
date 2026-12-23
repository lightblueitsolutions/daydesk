"use client";

import { useCallback } from "react";
import { stateOf, type When } from "@/modules/pcs/pc";
import { Picture } from "@/modules/screenshots/picture";
import { Button } from "@/ui/button";
import { Segments } from "@/ui/chips";
import { Popup } from "@/ui/dialog";
import { Icon } from "@/ui/icon";
import { StatusMark, Tag } from "@/ui/marks";
import { askSeconds, nameOnTile, roundSeconds, secondsWords, timeWords, type LiveLook, type WallPc } from "./live";

type Shown = LiveLook["pictures"][number];

/** A fresh screenshot, with the moment it was taken. */
function Still(props: { pc: WallPc; picture?: Shown; when: When; note?: string; failed?: boolean }) {
  const { pc, picture, when, note } = props;
  return (
    <>
      {picture ? (
        <Picture whole bar={pc.number} link={picture.link} note={note} />
      ) : (
        <Picture bar={pc.number} note={note ?? "Waiting for a screenshot…"} />
      )}
      {props.failed && <span className="fall">Screenshot only — live video unavailable</span>}
      {picture && !note && <span className="ts fts">Screenshot {secondsWords(picture.at, when.timeZone)}</span>}
    </>
  );
}

function Under({ pc, when, place }: { pc: WallPc; when: When; place?: boolean }) {
  const where = place && [pc.location, pc.area].filter(Boolean).join(" › ");
  return (
    <span className="row under">
      <StatusMark kind={stateOf(pc, when)[0]} />
      <b>{nameOnTile(pc)}</b>
      <span className="ts">{[pc.number, where].filter(Boolean).join(" · ")}</span>
    </span>
  );
}

function Frame(props: {
  title: string;
  note: string;
  still: boolean;
  left: number;
  onKeep: () => void;
  onClose: () => void;
  tools?: React.ReactNode;
  children: React.ReactNode;
  buttons: React.ReactNode;
}) {
  const { left } = props;
  return (
    <Popup wide title={props.title} note={props.note} onClose={props.onClose}>
      <div className="bb">
        <div className="row" style={{ marginBottom: 10 }}>
          {props.still ? <Tag>Screenshots</Tag> : <span className="badge live">Live</span>}
          <span className="mono" role="timer" aria-label="Time watched">
            {timeWords(roundSeconds - left)}
          </span>
          {props.tools}
        </div>
        <div role="alert">
          {left <= askSeconds && (
            <div className="ban" style={{ marginBottom: 10 }}>
              <Icon name="clock" />
              <span className="sp">
                <b>Are you still watching?</b> This view ends at 5 minutes if you don&apos;t answer.
              </span>
              <Button look="main" small onClick={props.onKeep}>
                Keep watching
              </Button>
            </div>
          )}
        </div>
        {props.children}
        <p className="note" style={{ marginTop: 10 }}>
          Nothing appears on the employee&apos;s PC in any mode. This session is in the audit trail.
        </p>
      </div>
      <div className="bf">
        <span className="sp" />
        {props.buttons}
      </div>
    </Popup>
  );
}

type Common = { when: When; left: number; onKeep: () => void; onClose: () => void };

/** The window with up to 4 PCs as screenshots. */
export function FourWindow(
  props: Common & {
    pcs: { pc: WallPc; picture?: Shown; note?: string }[];
    onOpen: (pc: WallPc) => void;
  },
) {
  return (
    <Frame
      {...props}
      still
      title="Watch 4 at once"
      note="A fresh screenshot of each PC every 2 to 3 seconds. Click one for live video."
      buttons={
        <Button look="main" onClick={props.onClose}>
          Close
        </Button>
      }
    >
      <div className="stage4">
        {props.pcs.map(({ pc, picture, note }) => (
          <button
            key={pc.id}
            type="button"
            className="stage"
            title={`Open live video of ${pc.number}`}
            onClick={() => props.onOpen(pc)}
          >
            <Still pc={pc} picture={picture} when={props.when} note={note} />
            <Under pc={pc} when={props.when} />
          </button>
        ))}
      </div>
    </Frame>
  );
}

function Playing({ stream, muted, label }: { stream: MediaStream; muted: boolean; label: string }) {
  const connect = useCallback(
    (video: HTMLVideoElement | null) => {
      if (video) video.srcObject = stream;
    },
    [stream],
  );
  return <video ref={connect} autoPlay playsInline muted={muted} aria-label={label} />;
}

type OneProps = Common & {
  pc: WallPc;
  screens: number;
  /** 0 is every screen. */
  screen: number;
  onScreen: (screen: number) => void;
  onBack?: () => void;
  stream?: MediaStream;
  /** Video couldn't connect. */
  failed: boolean;
  pictures: Shown[];
  muted: boolean;
  onMute: () => void;
  shot: { waits: boolean; take: () => void };
  recording: { on: boolean; waits: boolean; change: () => void };
};

/** The window with one PC. */
export function OneWindow({ pc, when, screen, pictures, ...props }: OneProps) {
  const screens = Array.from({ length: props.screens }, (_, n) => n + 1);
  const pictureOf = (one: number) => pictures.find((picture) => picture.screen === one);
  return (
    <Frame
      {...props}
      still={screen === 0}
      title="Live view"
      note={`${pc.number} · ${pc.windowsName}`}
      tools={
        <>
          {props.onBack && (
            <Button small icon="chevron-left" onClick={props.onBack}>
              Back to 4 screens
            </Button>
          )}
          <span className="sp" />
          {props.screens > 1 && (
            <Segments
              label="Screen"
              options={[...screens.map((one) => [String(one), `Screen ${one}`] as const), ["0", "All screens"]]}
              chosen={String(screen)}
              choose={(chosen) => props.onScreen(Number(chosen))}
            />
          )}
          <Button small on={!props.muted} icon={props.muted ? "volume-off" : "volume"} onClick={props.onMute}>
            {props.muted ? "Unmute" : "Mute"}
          </Button>
        </>
      }
      buttons={
        <>
          <Button icon="capture" disabled={props.shot.waits} onClick={props.shot.take}>
            Screenshot
          </Button>
          <Button
            icon="record"
            look={props.recording.on ? "danger" : undefined}
            disabled={props.recording.waits || (screen === 0 && !props.recording.on)}
            title={screen === 0 ? "A recording is of one screen. Choose a screen first." : undefined}
            onClick={props.recording.change}
          >
            {props.recording.on ? "Stop recording" : "Record"}
          </Button>
          <Button look="main" onClick={props.onClose}>
            End live view
          </Button>
        </>
      }
    >
      {screen === 0 ? (
        <div className="stage4">
          {screens.map((one) => (
            <div className="stage" key={one}>
              <Still pc={pc} picture={pictureOf(one)} when={when} />
              <div className="small under">Screen {one} · latest screenshot</div>
            </div>
          ))}
        </div>
      ) : (
        <div className="stage">
          {props.failed ? (
            <Still failed pc={pc} picture={pictureOf(screen)} when={when} />
          ) : props.stream ? (
            <Playing stream={props.stream} muted={props.muted} label={`Live video of ${pc.number}`} />
          ) : (
            <Picture bar={pc.number} note="Connecting to the PC…" />
          )}
          <Under pc={pc} when={when} place />
        </div>
      )}
    </Frame>
  );
}
