"use client";

import { useEffect, useState } from "react";
import { rememberOnDevice } from "@/lib/device-memory";
import { devicesIn, sinceWhen, type PrivateTimes } from "@/modules/private-time/private-time";
import { useTerms } from "@/modules/words/context";
import { Button, ButtonLink } from "@/ui/button";
import { Icon } from "@/ui/icon";
import type { FrameProps } from "./types";

const everyFiveMinutes = 5 * 60_000;

/** Shows when a newer version is live than the one this page was loaded with. */
export function UpdateBar() {
  const [newer, setNewer] = useState(false);
  useEffect(() => {
    const check = async () => {
      if (document.visibilityState === "hidden") return;
      const live = await fetch("/api/version", { cache: "no-store" }).then(
        (answer) => (answer.ok ? answer.json() : undefined),
        () => undefined,
      );
      if (live?.version && live.version !== process.env.NEXT_PUBLIC_APP_VERSION) setNewer(true);
    };
    const timer = setInterval(check, everyFiveMinutes);
    document.addEventListener("visibilitychange", check);
    return () => {
      clearInterval(timer);
      document.removeEventListener("visibilitychange", check);
    };
  }, []);
  if (!newer) return null;
  return (
    <div className="updbar" role="status">
      <span>New update available</span>
      <Button small onClick={() => location.reload()}>
        Update
      </Button>
    </div>
  );
}

/**
 * Says that the person's own Private time is on, or they forget it and work on without a record of it. Nothing closes it but
 * the end of Private time, and that is on the device.
 */
export function PrivateTimeBar(props: { times: PrivateTimes; timeZone: string; logsTime?: boolean }) {
  const { times, timeZone, logsTime } = props;
  const { task } = useTerms();
  return (
    <div className="stays" role="status">
      {times.length > 0 && (
        <div className="ban danger topban">
          <Icon name="eye-off" />
          <span className="sp">
            <b>Private time is on.</b> Nothing is captured on {devicesIn(times)}: no screenshots, apps, typing or live
            view.
            <span className="small">
              On since {sinceWhen(times, timeZone)}.
              {logsTime && ` No time can be logged on a ${task.one} until it ends.`} To end it, click the DayDesk sign
              near the clock of {times.length > 1 ? "each computer" : "that computer"}, then Private time, then End
              private time.
            </span>
          </span>
        </div>
      )}
    </div>
  );
}

/** What the person still has to do. It stays until it is done. */
export const Reminders = ({ reminders }: { reminders: NonNullable<FrameProps["reminders"]> }) =>
  reminders.map((reminder) => (
    <div className="ban topban" key={reminder.href} role="region" aria-label="Reminder">
      <Icon name="key" />
      <span className="sp">{reminder.text}</span>
      <ButtonLink small href={reminder.href}>
        {reminder.label}
      </ButtonLink>
    </div>
  ));

/** Messages from DayDesk, newest first. A closed one stays closed on this device, and the server then leaves it out. */
export function Announcements({ messages, closed }: NonNullable<FrameProps["announcements"]>) {
  const [closedNow, setClosedNow] = useState<string[]>([]);
  const gone = [...closed, ...closedNow];
  const close = (id: string) => {
    setClosedNow([...closedNow, id]);
    rememberOnDevice("closed-banners", [...gone, id].slice(-20).join(","));
  };
  return messages
    .filter((message) => !gone.includes(message.id))
    .map((message) => (
      <div className="ban info topban" key={message.id} role="region" aria-label="Message from DayDesk">
        <Icon name="bell" />
        <span className="sp">{message.text}</span>
        <Button look="quiet" small icon="close" aria-label="Close banner" onClick={() => close(message.id)} />
      </div>
    ));
}
