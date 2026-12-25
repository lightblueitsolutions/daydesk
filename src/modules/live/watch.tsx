"use client";

import { useEffect, useEffectEvent, useRef, useState } from "react";
import type { RelayServer } from "@/lib/relay";
import type { When } from "@/modules/devices/device";
import { showToast } from "@/ui/toast";
import { sendOffer, showScreen, startRecording, stopRecording, takeShot } from "./actions";
import { endedWords, shotsOffWords, type LiveLook, type View, type WallDevice } from "./live";
import { openVideo, type Video } from "./video";
import { reach, useViews } from "./views";
import { FourWindow, OneWindow } from "./window";

type Props = { when: When; onOver: () => void; onGone: () => void };

/** Up to 4 devices, each as a fresh screenshot every few seconds. */
export function WatchFour({
  devices,
  when,
  onOpen,
  onOver,
  onGone,
}: Props & { devices: WallDevice[]; onOpen: (device: WallDevice) => void }) {
  const live = useViews({ devices, wall: true, onOver, onGone });
  return (
    <FourWindow
      when={when}
      left={live.left}
      onKeep={() => void live.keep(false)}
      onClose={() => live.over()}
      onOpen={(device) => {
        live.leave();
        onOpen(device);
      }}
      devices={devices.map((device) => {
        const view = live.views.find(({ deviceId }) => deviceId === device.id);
        const look = live.looks.find(({ id }) => id === view?.id);
        // Someone can leave in the moment between the wall and this window.
        if (live.views.length && !view) return { device, note: `${device.number} can't be watched right now.` };
        if (!look) return { device };
        if (look.ended !== undefined) return { device, note: endedWords(look.ended, device.number) };
        return { device, picture: look.pictures[0] };
      })}
    />
  );
}

/** One device as video, or as fresh screenshots when video can't connect. */
export function WatchOne({
  device,
  when,
  onBack,
  onOver,
  onGone,
}: Props & { device: WallDevice; onBack?: () => void }) {
  const [screen, setScreen] = useState(1);
  const [stream, setStream] = useState<MediaStream>();
  const [failed, setFailed] = useState(false);
  const [muted, setMuted] = useState(true);
  const [clip, setClip] = useState<string>();
  const [waits, setWaits] = useState<"shot" | "clip">();
  const [shots, setShots] = useState({ asked: 0, lost: 0 });
  const video = useRef<Video>(undefined);
  const servers = useRef<RelayServer[]>([]);
  /** What the site and the device have to show, and whether they are being told now. */
  const showing = useRef(1);
  const hasFailed = useRef(false);
  const asVideo = () => showing.current > 0 && !hasFailed.current;
  const telling = useRef(0);

  const live = useViews({
    devices: [device],
    wall: false,
    onOver,
    onGone,
    onStarted: ({ views, servers: relay }) => {
      servers.current = relay;
      void startVideo(views[0]!);
    },
    onLook,
  });
  const view = live.views[0];
  const look = live.looks.find((one): one is LiveLook => one.id === view?.id && one.ended === undefined);

  function endVideo() {
    video.current?.close();
    video.current = undefined;
    setStream(undefined);
  }
  const leave = useEffectEvent(endVideo);
  useEffect(() => () => leave(), []);

  async function tell(on: View) {
    telling.current++;
    const shown = await reach(showScreen(on, showing.current, asVideo()));
    telling.current--;
    return shown;
  }
  /** Fresh screenshots in the place of video. `onLook` asks again if the site couldn't be reached. */
  async function askStills(on: View) {
    const shown = await tell(on);
    if (!shown.ok && shown.problem === shotsOffWords)
      live.over("Live video couldn't connect, and screenshots are off for this person.");
    return shown.ok;
  }
  async function fallBack(on: View) {
    endVideo();
    setFailed(true);
    hasFailed.current = true;
    if (await askStills(on)) showToast("Video could not connect: fresh screenshot every 2 to 3 seconds");
  }
  async function startVideo(on: View, renewed?: RelayServer[]) {
    let mine: Video | undefined = renewed && video.current;
    try {
      mine ??= video.current = openVideo(servers.current, on.sound, {
        shows: setStream,
        fails: () => {
          if (video.current === mine) void fallBack(on);
        },
      });
      const offer = await mine.offer(renewed);
      // Closed, or changed to every screen, in the meantime.
      if (video.current !== mine) return;
      const sent = await reach(sendOffer(on, offer));
      if (video.current !== mine) return;
      if (sent.ok) mine.sent(sent.answer);
      else void fallBack(on);
    } catch {
      // A browser in which video connections are switched off.
      if (!mine || video.current === mine) void fallBack(on);
    }
  }

  function onLook(now: LiveLook) {
    if (view && now.noVideo && video.current) void fallBack(view);
    if (view && !telling.current && (now.video !== asVideo() || now.screen !== showing.current)) void askStills(view);
    if (now.answer) void video.current?.take(now.answer, now.answerNo);
    if (now.recording !== null || !waits) {
      // It can end by itself, after 10 minutes or when the device stops it.
      if (clip && now.recording === null) showToast("The recording has ended. It appears under Recordings.");
      setClip(now.recording ?? undefined);
    }
    if (shots.asked && !now.shotsWaiting) {
      showToast(
        now.shotsLost > shots.lost
          ? "The device didn't send the screenshot. Try again."
          : "Screenshot saved to the timeline and logged",
      );
      setShots({ asked: 0, lost: now.shotsLost });
    }
  }

  async function choose(next: number) {
    if (!view || next === screen) return;
    const before = showing.current;
    showing.current = next;
    setScreen(next);
    const shown = await tell(view);
    // Another screen was chosen in the meantime.
    if (showing.current !== next) return;
    if (!shown.ok) {
      showing.current = before;
      setScreen(before);
      return showToast(shown.problem);
    }
    if (!asVideo()) endVideo();
    else if (!video.current) await startVideo(view);
  }

  async function keep() {
    const relay = await live.keep(!failed);
    if (!relay || !view) return;
    servers.current = relay;
    if (video.current) await startVideo(view, relay);
  }

  async function shoot() {
    if (!view) return;
    setWaits("shot");
    const taken = await reach(takeShot(view));
    setWaits(undefined);
    if (taken.ok) setShots((before) => ({ ...before, asked: taken.answer }));
    else showToast(taken.problem);
  }

  async function record() {
    if (!view) return;
    setWaits("clip");
    if (clip) {
      const stopped = await reach(stopRecording(clip));
      if (stopped.ok) setClip(undefined);
      showToast(stopped.ok ? "Recording saved under Recordings" : stopped.problem);
    } else {
      const started = await reach(startRecording(view, screen));
      if (started.ok) setClip(started.answer.id);
      showToast(started.ok ? "Recording started" : started.problem);
    }
    setWaits(undefined);
  }

  return (
    <OneWindow
      device={device}
      when={when}
      left={live.left}
      onKeep={() => void keep()}
      onClose={() => live.over()}
      onBack={
        onBack &&
        (() => {
          live.leave();
          onBack();
        })
      }
      screens={view?.screens ?? device.screens}
      screen={screen}
      onScreen={(next) => void choose(next)}
      stream={stream}
      failed={failed}
      pictures={look?.pictures ?? []}
      muted={muted}
      onMute={() => (view?.sound && stream ? setMuted(!muted) : showToast("Sound not available on this device."))}
      shot={{ waits: !view || waits === "shot" || shots.asked > 0, take: () => void shoot() }}
      recording={{ on: Boolean(clip), waits: !view || waits === "clip", change: () => void record() }}
    />
  );
}
