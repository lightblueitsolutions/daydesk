import { deviceEntrance } from "@/modules/devices/entrance";

/** What a PC noted since its last upload (docs/device-messages.md). The reply names what can't be saved. */
export const POST = deviceEntrance({
  runs: "device_upload_batch",
  needsKey: true,
  values: (message) => ({
    batch_id: message.batchId,
    events: message.events,
    minutes: message.minutes,
    apps: message.apps,
    hardware: message.hardware,
    notices: message.notices,
    logs: { prints: message.prints },
  }),
  reply: (result) => {
    const minutes = result.refused_minutes as string[];
    return { refused: result.refused, ...(minutes.length > 0 && { refusedMinutes: minutes }) };
  },
});
