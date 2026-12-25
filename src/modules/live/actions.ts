"use server";

import { redirect } from "next/navigation";
import { asPerson, DatabaseRefusal, run, sessionEnded } from "@/lib/database/clients";
import { cleanUpIsSetUp, deleteFile, fileStoreIsSetUp, viewLink } from "@/lib/file-store/store";
import { relayServers, type RelayServer } from "@/lib/relay";
import { wakeDevices } from "@/lib/wake";
import { failed, later, wayBack } from "@/modules/sign-in/server";
import { livePage, shotsOffWords, type LiveLook, type Look, type Started, type View } from "./live";

export type Answered<T> = { ok: true; answer: T } | { ok: false; problem: string };

async function ask<T>(
  name: string,
  values: Record<string, unknown>,
  problem: string,
  refusals: Record<string, string> = {},
): Promise<Answered<T>> {
  try {
    return { ok: true, answer: await run<T>(await asPerson(), name, values) };
  } catch (error) {
    if (sessionEnded(error)) redirect(await wayBack(livePage));
    const known =
      error instanceof DatabaseRefusal && (refusals[`${error.code}: ${error.detail}`] ?? refusals[error.code]);
    return { ok: false, problem: known || failed(error, problem).problem || problem };
  }
}

const ended = { expired: "This live view has ended." };
const cant = "Couldn't start the live view. Try again.";

/** Starts to watch one device as video, or up to 4 as fresh screenshots. */
export async function startLive(devices: string[], wall: boolean): Promise<Answered<Started>> {
  const started = await ask<View[]>("live_start", { devices, wall }, cant, {
    limit_reached: "25 live views are already open in your company. Close one and try again.",
    offline: "This device is offline.",
    not_found: "This device can't be watched right now.",
  });
  if (!started.ok) return started;
  const views = started.answer;
  // A video begins once the browser has made its offer.
  if (wall) later(() => wakeDevices(views.map(({ deviceId }) => deviceId)));
  return { ok: true, answer: { views, servers: wall ? [] : await relayServers() } };
}

/** The browser's half of the connection. The answer comes with `lookLive`. */
export async function sendOffer(view: View, offer: string): Promise<Answered<number>> {
  const sent = await ask<number>("live_offer", { session: view.id, offer }, cant, ended);
  if (sent.ok) later(() => wakeDevices([view.id]));
  return sent;
}

/** Another screen, every screen (0), or screenshots in the place of video. */
export async function showScreen(view: View, screen: number, video: boolean): Promise<Answered<null>> {
  const shown = await ask<null>("live_show", { session: view.id, screen_no: screen, video }, "Try again.", {
    ...ended,
    "invalid: off": shotsOffWords,
  });
  if (shown.ok) later(() => wakeDevices([view.id]));
  return shown;
}

/** Five more minutes. A video gets a new password for the relay. */
export async function keepWatching(views: View[], video: boolean): Promise<Answered<RelayServer[]>> {
  const kept = await ask<string>("live_extend", { sessions: views.map(({ id }) => id) }, "Try again.", ended);
  if (!kept.ok) return kept;
  later(() => wakeDevices(views.map(({ id }) => id)));
  return { ok: true, answer: video ? await relayServers() : [] };
}

type Stored = Omit<LiveLook, "pictures"> & { pictures: { screen: number; at: string; path: string }[] };

/** What is new, and that the viewer is still there. */
export async function lookLive(ids: string[]): Promise<Answered<Look[]>> {
  const seen = await ask<(Stored | Exclude<Look, LiveLook>)[]>("live_look", { sessions: ids }, "Try again.");
  if (!seen.ok) return seen;
  const ready = fileStoreIsSetUp();
  return {
    ok: true,
    answer: seen.answer.map((look): Look => {
      if (look.ended !== undefined) return look;
      const { pictures } = look as Stored;
      return {
        ...(look as Stored),
        pictures: pictures.map(({ path, ...picture }) => ({ ...picture, link: ready ? viewLink(path) : null })),
      };
    }),
  };
}

/** Closes views. Their pictures go at once, and the scheduler looks again after the device's last link has ended. */
export async function endLive(views: View[]): Promise<void> {
  const closed = await ask<{ ended: string[]; files: string[] }>(
    "live_end",
    { sessions: views.map(({ id }) => id) },
    "Try again.",
  );
  if (!closed.ok || !closed.answer.ended.length) return;
  const { ended, files } = closed.answer;
  later(() => wakeDevices(ended));
  if (cleanUpIsSetUp()) later(() => Promise.all(files.map(deleteFile)));
}

/** A screenshot of what the viewer watches. */
export async function takeShot(view: View): Promise<Answered<number>> {
  const taken = await ask<number>("capture_now", { session: view.id }, "Couldn't take the screenshot. Try again.", {
    ...ended,
    "invalid: off": shotsOffWords,
    limit_reached: "Wait until the last screenshots have arrived.",
  });
  if (taken.ok) later(() => wakeDevices([view.id]));
  return taken;
}

export async function startRecording(view: View, screen: number): Promise<Answered<{ id: string }>> {
  const started = await ask<{ id: string }>(
    "record_start",
    { device: view.deviceId, screen_no: screen },
    "Couldn't save the recording.",
    {
      offline: "Recording failed: device went offline.",
      not_found: "This device can't be recorded right now.",
      "invalid: off": shotsOffWords,
    },
  );
  if (started.ok) later(() => wakeDevices([view.deviceId]));
  return started;
}

export async function stopRecording(clip: string): Promise<Answered<null>> {
  const stopped = await ask<null>("record_stop", { recording: clip }, "Couldn't save the recording.");
  if (stopped.ok) later(() => wakeDevices([clip]));
  return stopped;
}
