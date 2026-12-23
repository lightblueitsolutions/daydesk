"use client";

import { useEffect, useEffectEvent, useState } from "react";
import { sawBell } from "@/modules/notices/actions";
import { emptyBell, noticeWords, type Bell } from "@/modules/notices/bell";
import { alertChoice, tellInBrowser } from "@/modules/notices/browser-alerts";
import type { Words } from "@/modules/words/words";

const everyMinute = 60_000;

/** The bell of the person who is signed in, or nothing when the page couldn't get it. While the page is in view, it looks for something new each minute.
 * With browser notifications on it also looks behind other windows, because that is where they are for. */
export function useBell(first: Bell | undefined, timeZone: string, words: Words) {
  const [bell, setBell] = useState({ first, now: first ?? emptyBell });
  // The page was loaded or refreshed since.
  if (bell.first !== first) setBell({ first, now: first ?? bell.now });
  const tell = useEffectEvent((notices: Bell["notices"]) =>
    tellInBrowser(notices, (notice) => noticeWords(notice, { timeZone, now: new Date(), words })),
  );
  useEffect(() => tell(first?.notices ?? []), [first]);
  useEffect(() => {
    const look = async () => {
      if (document.visibilityState === "hidden" && alertChoice() !== "on") return;
      // Without the internet, or an answer, the bell keeps what it had.
      const answer = await fetch("/api/bell", { cache: "no-store" }).catch(() => undefined);
      if (answer?.status === 401) return stop();
      const now: Bell | undefined = answer?.ok ? await answer.json().catch(() => undefined) : undefined;
      if (!now) return;
      setBell((last) => ({ ...last, now }));
      tell(now.notices);
    };
    const timer = setInterval(look, everyMinute);
    document.addEventListener("visibilitychange", look);
    const stop = () => {
      clearInterval(timer);
      document.removeEventListener("visibilitychange", look);
    };
    return stop;
  }, []);
  const { notices, waiting } = bell.now;
  const now = new Date();
  return {
    notices: notices.flatMap((notice) => noticeWords(notice, { timeZone, now, words }) ?? []),
    newNotices: waiting,
    onNoticesOpen: () => {
      const [newest] = notices;
      if (!waiting || !newest) return;
      setBell((last) => ({ ...last, now: { ...last.now, waiting: 0 } }));
      void sawBell(newest.at);
    },
  };
}
