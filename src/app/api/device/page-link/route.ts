import { fileStoreIsSetUp, uploadLink } from "@/lib/file-store/store";
import { deviceEntrance } from "@/modules/devices/entrance";

const type = "image/webp";

/** Asks where to put the image of one printed page (docs/device-messages.md). */
export const POST = deviceEntrance({
  runs: "device_page_link",
  needsKey: true,
  isReady: fileStoreIsSetUp,
  values: (message) => ({ media_id: message.id, print_id: message.print, page_no: message.page, bytes: message.bytes }),
  reply: ({ done, path }, { bytes }) =>
    done ? { done } : { done, type, picture: uploadLink(path as string, type, bytes as number) },
});
