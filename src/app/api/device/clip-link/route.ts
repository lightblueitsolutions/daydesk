import { fileStoreIsSetUp, uploadLink } from "@/lib/file-store/store";
import { deviceEntrance } from "@/modules/devices/entrance";

const type = "video/mp4";

/** Asks where to put a clip that the site or a rule asked for (docs/device-messages.md). */
export const POST = deviceEntrance({
  runs: "device_clip_link",
  needsKey: true,
  isReady: fileStoreIsSetUp,
  values: (message) => ({
    recording: message.id,
    started_at: message.at,
    account: message.account,
    seconds: message.seconds,
    screen_no: message.screen,
    bytes: message.bytes,
    fire: message.fire,
  }),
  reply: ({ done, path }, { bytes }) =>
    done ? { done } : { done, type, clip: uploadLink(path as string, type, bytes as number) },
});
