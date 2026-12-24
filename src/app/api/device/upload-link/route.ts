import { fileStoreIsSetUp, uploadLink } from "@/lib/file-store/store";
import { deviceEntrance } from "@/modules/devices/entrance";

const type = "image/webp";

/** Asks where to put one screenshot (docs/device-messages.md). The device then sends the picture straight to the file store. */
export const POST = deviceEntrance({
  runs: "device_upload_link",
  needsKey: true,
  isReady: fileStoreIsSetUp,
  values: (message) => ({
    media_id: message.id,
    kind: message.kind,
    taken_at: message.at,
    account: message.account,
    screen_no: message.screen,
    bytes: message.bytes,
    thumb_bytes: message.smallBytes,
    is_blurred: message.blurred,
    reason: message.reason,
    fire: message.fire,
  }),
  reply: ({ done, path, thumb_path }, { bytes, smallBytes }) =>
    done
      ? { done }
      : {
          done,
          type,
          picture: uploadLink(path as string, type, bytes as number),
          small: uploadLink(thumb_path as string, type, smallBytes as number),
        },
});
