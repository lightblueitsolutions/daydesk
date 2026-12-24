"use client";

import { useRouter } from "next/navigation";
import { useEffect, useEffectEvent, useState } from "react";
import type { PrivateTimes } from "@/modules/private-time/private-time";

const everyMinute = 60_000;
/** While it is on, the page looks more often: once it has ended, the PC records again, and the notice would be wrong. */
const whileOn = 15_000;
/** Without an answer for this long nobody knows whether it is still on, so the page doesn't say so any more. */
const believedFor = 2 * 60_000;

/** Where the person's own Private time is on. Only someone who can have Private time is asked about it. */
export function usePrivateTime(first: PrivateTimes, mayHave: boolean) {
  const router = useRouter();
  const [known, setKnown] = useState({ first, now: first });
  // The page was loaded or refreshed since.
  if (known.first !== first) setKnown({ first, now: first });
  const isOn = known.now.length > 0;
  const take = useEffectEvent((now: PrivateTimes) => {
    if (JSON.stringify(now) === JSON.stringify(known.now)) return;
    setKnown((last) => ({ ...last, now }));
    // The timer and the pages about time change with it.
    if (now.length > 0 !== isOn) router.refresh();
  });
  const looks = mayHave || isOn;
  useEffect(() => {
    if (!looks) return;
    let answeredAt = Date.now();
    const look = async () => {
      if (document.visibilityState === "hidden") return;
      const answer = await fetch("/api/private-time", { cache: "no-store" }).catch(() => undefined);
      if (answer?.status === 401) {
        take([]);
        return stop();
      }
      const now: PrivateTimes | undefined = answer?.ok ? await answer.json().catch(() => undefined) : undefined;
      if (now) {
        answeredAt = Date.now();
        take(now);
      } else if (Date.now() - answeredAt > believedFor) take([]);
    };
    const timer = setInterval(look, isOn ? whileOn : everyMinute);
    // Private time begins and ends in a window of the PC, and then the person comes back to this one.
    window.addEventListener("focus", look);
    document.addEventListener("visibilitychange", look);
    const stop = () => {
      clearInterval(timer);
      window.removeEventListener("focus", look);
      document.removeEventListener("visibilitychange", look);
    };
    return stop;
  }, [looks, isOn]);
  return known.now;
}
