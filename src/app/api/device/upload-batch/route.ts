import { deviceEntrance } from "@/modules/devices/entrance";

/** What a PC noted since its last upload. The reply names the events that can't be saved. */
export const POST = deviceEntrance({
  runs: "device_upload_batch",
  needsKey: true,
  values: (message) => ({ batch_id: message.batchId, events: message.events }),
  reply: (result) => ({ refused: result.refused }),
});
