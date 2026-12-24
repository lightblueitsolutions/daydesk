import "server-only";

import { asServer, run } from "./database/clients";
import { databaseUrl, publishableKey, serverKey } from "./database/keys";

/** Where a device listens for that. The key in it is the one that every browser has. */
export const wakeAddress = () =>
  `${databaseUrl().replace(/^http/, "ws")}/realtime/v1/websocket?apikey=${encodeURIComponent(publishableKey())}`;

/**
 * Tells devices "check in now" (04-architecture.md section 3.6). The message is always empty: what there is to do comes with the
 * check-in, for which the device needs its own key. These are the only public channels in DayDesk. Without this a device hears of it
 * within a minute. A device is named by its id, or by that of a live view, a recording or an uninstall request. Previews don't have the key, so they leave devices alone.
 */
export async function wakeDevices(ids: string[]) {
  if (!serverKey()) return;
  const channels = await run<string[]>(asServer(), "wake_channels", { ids });
  if (!channels.length) return;
  const answer = await fetch(`${databaseUrl()}/realtime/v1/api/broadcast`, {
    method: "POST",
    headers: { "Content-Type": "application/json", apikey: publishableKey() },
    body: JSON.stringify({
      messages: channels.map((topic) => ({ topic, event: "check-in", payload: {}, private: false })),
    }),
    cache: "no-store",
    signal: AbortSignal.timeout(5000),
  });
  // Never with a channel's name.
  if (!answer.ok) throw new Error(`Realtime answered ${answer.status}`);
}
