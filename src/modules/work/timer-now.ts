"use client";

import { useRouter } from "next/navigation";
import { createContext, useContext, useEffect, useEffectEvent, useState } from "react";
import { movedOn, type TimerNow } from "./timer";

/** The timer of the person who is signed in. Nothing for someone without a Work login. */
export const TimerContext = createContext<TimerNow | undefined>(undefined);
export const useTimer = () => useContext(TimerContext);

const everyMinute = 60_000;

/** Keeps the timer right while a page stays open: another tab, the PC or the safety stop may change it. */
export function useTimerNow(first: TimerNow | undefined) {
  const router = useRouter();
  const [known, setKnown] = useState({ first, now: first });
  // The page was loaded or refreshed since.
  if (known.first !== first) setKnown({ first, now: first });
  const take = useEffectEvent((now: TimerNow) => {
    setKnown((last) => ({ ...last, now }));
    if (known.now && movedOn(known.now, now)) router.refresh();
  });
  const runs = Boolean(known.now?.timer);
  const works = Boolean(first);
  useEffect(() => {
    if (!works) return;
    const look = async () => {
      if (document.visibilityState === "hidden") return;
      // Without the internet, or an answer, the clock goes on as it did.
      const answer = await fetch("/api/timer", { cache: "no-store" }).catch(() => undefined);
      if (answer?.status === 401) return stop();
      const now: TimerNow | undefined = answer?.ok ? await answer.json().catch(() => undefined) : undefined;
      if (now) take(now);
    };
    const timer = runs ? setInterval(look, everyMinute) : undefined;
    document.addEventListener("visibilitychange", look);
    const stop = () => {
      clearInterval(timer);
      document.removeEventListener("visibilitychange", look);
    };
    return stop;
  }, [works, runs]);
  return known.now;
}

/** How long the timer ran until this second. The database said how long until it answered. */
export function useSeconds({ timer, safety_hours }: TimerNow) {
  const [passed, setPassed] = useState({ since: timer, seconds: 0 });
  useEffect(() => {
    if (timer?.state !== "running") return;
    const from = Date.now();
    const tick = setInterval(() => setPassed({ since: timer, seconds: Math.floor((Date.now() - from) / 1000) }), 1000);
    return () => clearInterval(tick);
  }, [timer]);
  const seconds = (timer?.seconds ?? 0) + (passed.since === timer ? passed.seconds : 0);
  return Math.min(seconds, safety_hours * 3600);
}
