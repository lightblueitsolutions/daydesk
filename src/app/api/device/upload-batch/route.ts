import { placeIn } from "@/lib/database/visitor";
import { deviceEntrance } from "@/modules/devices/entrance";

/** What a device noted since its last upload (docs/device-messages.md). The reply names what can't be saved. */
export const POST = deviceEntrance({
  runs: "device_upload_batch",
  needsKey: true,
  mends: true,
  values: (message, headers) => ({
    batch_id: message.batchId,
    events: message.events,
    minutes: message.minutes,
    apps: message.apps,
    hardware: message.hardware,
    notices: message.notices,
    logs: {
      prints: message.prints,
      usb: message.usb,
      scans: message.scans,
      clipboard: message.clipboard,
      network: message.network,
      signIns: message.signIns,
      privateTimes: message.privateTimes,
      disputes: message.disputes,
      idleAnswers: message.idleAnswers,
      ruleFires: message.ruleFires,
      ruleAnswers: message.ruleAnswers,
      steadyInput: message.steadyInput,
      // About where the device is, by the network that this comes from. The database notes it only when that is switched on.
      place: placeIn(headers),
    },
  }),
  reply: (result) => {
    const minutes = result.refused_minutes as string[];
    return { refused: result.refused, ...(minutes.length > 0 && { refusedMinutes: minutes }) };
  },
});
