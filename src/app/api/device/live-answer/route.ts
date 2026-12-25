import { deviceEntrance, text } from "@/modules/devices/entrance";

/** The device's half of a live view's connection, or why there is none (docs/device-messages.md). */
export const POST = deviceEntrance({
  runs: "device_live_answer",
  needsKey: true,
  values: (message) => ({
    session: message.id,
    account: message.account,
    offer_no: message.offerNo,
    answer: text(message.answer),
    refused: text(message.refused),
  }),
  reply: ({ go_on }) => ({ goOn: go_on }),
});
