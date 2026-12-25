import { deviceEntrance, text } from "@/modules/devices/entrance";

/** What the productivity profile there says of apps and websites that came to the front. Only for a device with a rule about it. */
export const POST = deviceEntrance({
  runs: "device_judge",
  needsKey: true,
  mends: true,
  values: (message) => ({ account: text(message.account), items: message.items }),
  reply: (result) => ({ version: result.version, answers: result.answers }),
});
