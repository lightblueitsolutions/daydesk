import { deviceEntrance, text } from "@/modules/devices/entrance";

/** A new device joins with the company's code and gets its own key. */
export const POST = deviceEntrance({
  runs: "device_enrol",
  needsKey: false,
  values: (message) => ({
    request_id: message.requestId,
    enrolment_code: text(message.enrolmentCode),
    device_name: text(message.pcName),
    windows_version: text(message.windowsVersion),
    program_version: text(message.programVersion),
    // Programs from 0.1.12 on say which device it is, as codes of its serial numbers.
    ...(message.identity !== undefined && { identity: message.identity }),
  }),
  reply: (result) => ({ deviceKey: result.device_key }),
});
