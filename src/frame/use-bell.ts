"use client";

import { useEffect, useState } from "react";
import { sawBell } from "@/modules/notices/actions";
import { noticeWords, type Bell } from "@/modules/notices/bell";
import type { Words } from "@/modules/words/words";

const everyMinute = 60_000;

/** The bell of the person who is signed in. While the page is in view, it looks for something new each minute. */
export function useBell(first: Bell, timeZone: string, words: Words) {
  const [bell, setBell] = useState({ first, now: first });
  // The page was loaded or refreshed since.
  if (bell.first !== first) setBell({ first, now: first });
  useEffect(() => {
    const look = async () => {
      if (document.visibilityState === "hidden") return;
      const now: Bell | undefined = await fetch("/api/bell", { cache: "no-store" }).then(
        (answer) => (answer.ok ? answer.json() : undefined),
        () => undefined,
      );
      if (now) setBell((last) => ({ ...last, now }));
    };
    const timer = setInterval(look, everyMinute);
    document.addEventListener("visibilitychange", look);
    return () => {
      clearInterval(timer);
      document.removeEventListener("visibilitychange", look);
    };
  }, []);
  const { notices, waiting } = bell.now;
  const now = new Date();
  return {
    notices: notices.flatMap((notice) => noticeWords(notice, { timeZone, now, words }) ?? []),
    newNotices: waiting,
    onNoticesOpen: () => {
      if (!waiting) return;
      setBell((last) => ({ ...last, now: { ...last.now, waiting: 0 } }));
      void sawBell();
    },
  };
}
