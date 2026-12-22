"use client";

import { useEffect, useState, useSyncExternalStore } from "react";
import { rememberOnDevice, recallFromDevice } from "@/lib/device-memory";
import { Button } from "@/ui/button";
import { Icon } from "@/ui/icon";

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

const memoryName = "closed-banners";
const subscribeToNothing = () => () => {};

/** Messages from DayDesk, newest first. A closed one stays closed on this device. */
export function Announcements({ messages }: { messages: { id: string; text: string }[] }) {
  const remembered = useSyncExternalStore(
    subscribeToNothing,
    () => recallFromDevice(memoryName) ?? "",
    () => "",
  );
  const [closedNow, setClosedNow] = useState<string[]>([]);
  const closed = [...remembered.split(","), ...closedNow];
  const close = (id: string) => {
    setClosedNow([...closedNow, id]);
    rememberOnDevice(memoryName, [...closed, id].filter(Boolean).slice(-20).join(","));
  };
  return messages
    .filter((message) => !closed.includes(message.id))
    .map((message) => (
      <div className="ban info topban" key={message.id}>
        <Icon name="bell" />
        <span className="sp">{message.text}</span>
        <Button look="quiet" small icon="close" aria-label="Close banner" onClick={() => close(message.id)} />
      </div>
    ));
}
