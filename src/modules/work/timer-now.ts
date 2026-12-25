"use client";

import { useRouter } from "next/navigation";
import { createContext, useContext, useEffect, useEffectEvent, useState } from "react";
import { movedOn, type TimerNow } from "./timer";

/** The timer of the person who is signed in. Nothing for someone without a Work login. */
export const TimerContext = createContext<TimerNow | undefined>(undefined);
export const useTimer = () => useContext(TimerContext);

const everyMinute = 60_000;

/** Keeps the timer right while a page stays open: another tab, the device or the safety stop may change it. */
export function useTimerNow(first: TimerNow | undefined) {
  const router = useRouter();
  const [known, setKnown] = useState({ first, now: first });
  // The page was loaded or refreshed since.
  if (known.first !== first) setKnown({ first, now: first });
  const take = useEffectEvent((now: TimerNow) => {
    setKnown((last) => ({ ...last, now }));
    if (known.now && movedOn(known.now, now)) router.refresh();
  });
  const works = Boolean(first);
  useEffect(() => {
    if (!works) return;
    const look = async () => {
      if (document.visibilityState === "hidden") return;
      // Without the internet, or an answer, the clock goes on as it did.
      const answer = await fetch("/api/timer", { cache: "no-store" }).catch(() => undefined);
      if (answer?.status === 401) {
        setKnown((last) => ({ ...last, now: undefined }));
        return stop();
      }
      const now: TimerNow | undefined = answer?.ok ? await answer.json().catch(() => undefined) : undefined;
      if (now) take(now);
    };
    const timer = setInterval(look, everyMinute);
    document.addEventListener("visibilitychange", look);
    const stop = () => {
      clearInterval(timer);
      document.removeEventListener("visibilitychange", look);
    };
    return stop;
  }, [works]);
  return known.now;
}

/** When each answer about a timer arrived here. The clocks of the page that opens next count from there too. */
const arrivals = new WeakMap<object, number>();
function secondsSince(answer: object | null) {
  if (!answer) return 0;
  if (!arrivals.has(answer)) arrivals.set(answer, Date.now());
  return Math.max(0, Math.floor((Date.now() - arrivals.get(answer)!) / 1000));
}

/** How long the timer ran until this second. The database said how long until it answered. */
export function useSeconds({ timer, safety_hours }: TimerNow) {
  const [passed, setPassed] = useState(() => ({ since: timer, seconds: secondsSince(timer) }));
  useEffect(() => {
    if (timer?.state !== "running") return;
    const look = () => setPassed({ since: timer, seconds: secondsSince(timer) });
    // At once as well, for a page that was out of sight meanwhile.
    const first = setTimeout(look);
    const tick = setInterval(look, 1000);
    return () => {
      clearTimeout(first);
      clearInterval(tick);
    };
  }, [timer]);
  const more = timer?.state === "running" && passed.since === timer ? passed.seconds : 0;
  return Math.min((timer?.seconds ?? 0) + more, safety_hours * 3600);
}
