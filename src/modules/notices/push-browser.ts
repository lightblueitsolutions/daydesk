import { allowPush, removePush } from "./push-actions";

/** Public by design. Without it DayDesk can't send messages to browsers yet. */
const key = process.env.NEXT_PUBLIC_VAPID_PUBLIC_KEY;

export type PushState = "on" | "off" | "blocked" | "missing" | "iphone" | "later";

/** What this browser can do. Whether it is on is known by the server. */
export function pushState(isOn: boolean): PushState {
  if (!key) return "later";
  const can = "serviceWorker" in navigator && "PushManager" in window && "Notification" in window;
  // Safari on an iPhone or iPad has them only for a site on the Home Screen.
  if (!can) return /iPhone|iPad/.test(navigator.userAgent) || isTouchMac() ? "iphone" : "missing";
  if (Notification.permission === "denied") return "blocked";
  return isOn ? "on" : "off";
}
/** An iPad calls itself a Mac. */
const isTouchMac = () => /Macintosh/.test(navigator.userAgent) && navigator.maxTouchPoints > 1;

/** Asks the browser for its permission and gives the server the address of this browser. "not allowed" leaves all as it was. */
export async function switchPushOn(): Promise<"on" | "not allowed" | "failed"> {
  // First, and straight from the click: Safari and Firefox ask only then.
  if ((await Notification.requestPermission()) !== "granted") return "not allowed";
  try {
    await navigator.serviceWorker.register("/push.js", { updateViaCache: "none" });
    const { pushManager } = await navigator.serviceWorker.ready;
    const options = { userVisibleOnly: true, applicationServerKey: key };
    const subscription = await pushManager.subscribe(options).catch(async () => {
      // An address made for another key has to go first.
      await (await pushManager.getSubscription())?.unsubscribe();
      return pushManager.subscribe(options);
    });
    const { endpoint, keys } = subscription.toJSON();
    const saved = await allowPush({ endpoint: endpoint!, public_key: keys!.p256dh!, secret: keys!.auth! });
    return saved ? "on" : "failed";
  } catch {
    return "failed";
  }
}

export async function switchPushOff() {
  if (!(await removePush())) return false;
  const here = await navigator.serviceWorker.getRegistration("/").catch(() => undefined);
  await here?.pushManager
    .getSubscription()
    .then((subscription) => subscription?.unsubscribe())
    .catch(() => undefined);
  return true;
}
