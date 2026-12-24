"use client";

import { useEffect, useEffectEvent, useRef, useState } from "react";
import { showToast } from "@/ui/toast";
import { endLive, keepWatching, lookLive, startLive, type Answered } from "./actions";
import { endedWords, roundSeconds, type LiveLook, type Look, type Started, type View, type WallDevice } from "./live";

const LOOK_EVERY = 2500;
export const lost = { ok: false, problem: "Couldn't reach DayDesk. Try again." } as const;
/** An answer, also when the site can't be reached. Moving to the sign-in page happens by itself. */
export const reach = <T>(work: Promise<Answered<T>>): Promise<Answered<T>> => work.catch(() => lost);

type Options = {
  devices: WallDevice[];
  wall: boolean;
  onStarted?: (started: Started) => void;
  onLook?: (look: LiveLook) => void;
  /** The views have ended, or never began. */
  onOver: () => void;
  /** The page was left while the window was open. */
  onGone: () => void;
};

/** Starts views when their window opens, asks what is new every few seconds, and ends them when it closes. */
export function useViews({ devices, wall, onStarted, onLook, onOver, onGone }: Options) {
  const [views, setViews] = useState<View[]>([]);
  const [looks, setLooks] = useState<Look[]>([]);
  const [endsAt, setEndsAt] = useState<number>();
  const [left, setLeft] = useState(roundSeconds);
  const stage = useRef<"new" | "open" | "closed">("new");
  const running = useRef<View[]>([]);
  const leaving = useRef<ReturnType<typeof setTimeout>>(undefined);
  const nameOf = (view: View) => devices.find(({ id }) => id === view.deviceId)!.number;

  /** Ends them. It can be called more than once. */
  function leave() {
    stage.current = "closed";
    if (running.current.length) void endLive(running.current).catch(() => {});
    running.current = [];
  }
  function over(words?: string) {
    if (stage.current === "closed") return;
    leave();
    if (words) showToast(words);
    onOver();
  }

  const begin = useEffectEvent(async () => {
    const started = await reach(
      startLive(
        devices.map(({ id }) => id),
        wall,
      ),
    );
    if (stage.current === "closed") {
      // The window was closed before the answer came.
      if (started.ok) void endLive(started.answer.views).catch(() => {});
      return;
    }
    if (!started.ok) return over(started.problem);
    running.current = started.answer.views;
    setViews(started.answer.views);
    setEndsAt(Date.now() + roundSeconds * 1000);
    onStarted?.(started.answer);
  });
  const leftPage = useEffectEvent(() => {
    if (stage.current === "closed") return;
    leave();
    onGone();
  });
  useEffect(() => {
    if (stage.current === "new") {
      stage.current = "open";
      void begin();
    }
    // React can take a page away and bring it straight back. Only when it stays away the views end.
    clearTimeout(leaving.current);
    return () => {
      leaving.current = setTimeout(() => leftPage());
    };
  }, []);
  const look = useEffectEvent(async () => {
    const seen = await reach(lookLive(running.current.map(({ id }) => id)));
    if (!seen.ok || stage.current === "closed") return;
    setLooks((before) => seen.answer.map((one) => keepPictures(one, before)));
    const ended = seen.answer.filter((one) => one.ended !== undefined);
    if (ended.length === seen.answer.length) {
      const names = running.current.map(nameOf).join(", ");
      const why = ended.length ? ended[0]!.ended : "gone";
      running.current = [];
      return over(endedWords(why, names));
    }
    for (const one of seen.answer)
      if (one.ended === undefined) {
        setEndsAt(Date.now() + one.secondsLeft * 1000);
        onLook?.(one);
      }
  });
  const isRunning = views.length > 0;
  useEffect(() => {
    if (!isRunning) return;
    let timer: ReturnType<typeof setTimeout>;
    let stopped = false;
    const next = () => {
      timer = setTimeout(async () => {
        await look();
        if (!stopped) next();
      }, LOOK_EVERY);
    };
    next();
    return () => {
      stopped = true;
      clearTimeout(timer);
    };
  }, [isRunning]);

  useEffect(() => {
    if (endsAt === undefined) return;
    const show = () => setLeft(Math.max(0, Math.min(roundSeconds, Math.ceil((endsAt - Date.now()) / 1000))));
    show();
    const timer = setInterval(show, 1000);
    return () => clearInterval(timer);
  }, [endsAt]);

  /** Five more minutes. Answers whether it worked. */
  async function keep(video: boolean) {
    const kept = await reach(keepWatching(running.current, video));
    if (!kept.ok) {
      showToast(kept.problem);
      return;
    }
    setEndsAt(Date.now() + roundSeconds * 1000);
    showToast("Live view continues for another 5 minutes");
    return kept.answer;
  }

  return { views, looks, left, keep, leave, over };
}

/** A picture that is already shown keeps its link, so it isn't fetched again. */
function keepPictures(look: Look, before: Look[]): Look {
  const last = before.find(({ id }) => id === look.id);
  if (look.ended !== undefined || !last || last.ended !== undefined) return look;
  return {
    ...look,
    pictures: look.pictures.map(
      (picture) => last.pictures.find(({ screen, at }) => screen === picture.screen && at === picture.at) ?? picture,
    ),
  };
}
