import { deviceEntrance, text } from "@/modules/devices/entrance";

/** Says that a file is in its place (docs/device-messages.md). */
export const POST = deviceEntrance({
  runs: "device_media_done",
  needsKey: true,
  mends: true,
  values: (message) => ({ media_id: message.id, screen_text: text(message.text) }),
  reply: ({ saved }) => ({ saved }),
});
