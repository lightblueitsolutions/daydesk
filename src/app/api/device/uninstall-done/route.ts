import { deviceEntrance } from "@/modules/devices/entrance";

/** The program's last message, while it removes itself (docs/device-messages.md). */
export const POST = deviceEntrance({
  runs: "device_uninstall_done",
  needsKey: true,
  values: (message) => ({ request: message.id }),
  reply: ({ done }) => ({ done }),
});
