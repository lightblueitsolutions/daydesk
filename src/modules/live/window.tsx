"use client";

import { useCallback } from "react";
import { stateOf, type When } from "@/modules/devices/device";
import { Picture } from "@/modules/screenshots/picture";
import { Button } from "@/ui/button";
import { Segments } from "@/ui/chips";
import { Popup } from "@/ui/dialog";
import { Icon } from "@/ui/icon";
import { StatusMark, Tag } from "@/ui/marks";
import { askSeconds, nameOnTile, roundSeconds, secondsWords, timeWords, type LiveLook, type WallDevice } from "./live";

type Shown = LiveLook["pictures"][number];

/** A fresh screenshot, with the moment it was taken. */
function Still(props: { device: WallDevice; picture?: Shown; when: When; note?: string; failed?: boolean }) {
  const { device, picture, when, note } = props;
  return (
    <>
      {picture ? (
        <Picture whole bar={device.number} link={picture.link} note={note} />
      ) : (
        <Picture bar={device.number} note={note ?? "Waiting for a screenshot…"} />
      )}
      {props.failed && <span className="fall">Screenshot only — live video unavailable</span>}
      {picture && !note && <span className="ts fts">Screenshot {secondsWords(picture.at, when.timeZone)}</span>}
    </>
  );
}

function Under({ device, when, place }: { device: WallDevice; when: When; place?: boolean }) {
  const where = place && [device.location, device.area].filter(Boolean).join(" › ");
  return (
    <span className="row under">
      <StatusMark kind={stateOf(device, when)[0]} />
      <b>{nameOnTile(device)}</b>
      <span className="ts">{[device.number, where].filter(Boolean).join(" · ")}</span>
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
          Nothing appears on the employee&apos;s device in any mode. This session is in the audit trail.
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

/** The window with up to 4 devices as screenshots. */
export function FourWindow(
  props: Common & {
    devices: { device: WallDevice; picture?: Shown; note?: string }[];
    onOpen: (device: WallDevice) => void;
  },
) {
  return (
    <Frame
      {...props}
      still
      title="Watch 4 at once"
      note="A fresh screenshot of each device every 2 to 3 seconds. Click one for live video."
      buttons={
        <Button look="main" onClick={props.onClose}>
          Close
        </Button>
      }
    >
      <div className="stage4">
        {props.devices.map(({ device, picture, note }) => (
          <button
            key={device.id}
            type="button"
            className="stage"
            title={`Open live video of ${device.number}`}
            onClick={() => props.onOpen(device)}
          >
            <Still device={device} picture={picture} when={props.when} note={note} />
            <Under device={device} when={props.when} />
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
  device: WallDevice;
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

/** The window with one device. */
export function OneWindow({ device, when, screen, pictures, ...props }: OneProps) {
  const screens = Array.from({ length: props.screens }, (_, n) => n + 1);
  const pictureOf = (one: number) => pictures.find((picture) => picture.screen === one);
  return (
    <Frame
      {...props}
      still={screen === 0}
      title="Live view"
      note={`${device.number} · ${device.windowsName}`}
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
              <Still device={device} picture={pictureOf(one)} when={when} />
              <div className="small under">Screen {one} · latest screenshot</div>
            </div>
          ))}
        </div>
      ) : (
        <div className="stage">
          {props.failed ? (
            <Still failed device={device} picture={pictureOf(screen)} when={when} />
          ) : props.stream ? (
            <Playing stream={props.stream} muted={props.muted} label={`Live video of ${device.number}`} />
          ) : (
            <Picture bar={device.number} note="Connecting to the device…" />
          )}
          <Under device={device} when={when} place />
        </div>
      )}
    </Frame>
  );
}
