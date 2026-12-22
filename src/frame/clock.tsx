"use client";

import { useSyncExternalStore } from "react";

const everySecond = (tick: () => void) => {
  const timer = setInterval(tick, 1000);
  return () => clearInterval(timer);
};

/** The time where the chosen location is. The server leaves it blank, because its page can be older than now. */
export function Clock({ timeZone }: { timeZone: string }) {
  const time = useSyncExternalStore(
    everySecond,
    () => new Date().toLocaleTimeString("en-GB", { timeZone, hour: "2-digit", minute: "2-digit" }),
    () => "",
  );
  const zone = useSyncExternalStore(
    everySecond,
    () =>
      new Intl.DateTimeFormat("en-IN", { timeZone, timeZoneName: "short" })
        .formatToParts()
        .find((part) => part.type === "timeZoneName")?.value,
    () => "",
  );
  return (
    <span className="tclock" title={timeZone}>
      <span>{time}</span>
      <small>{zone}</small>
    </span>
  );
}
