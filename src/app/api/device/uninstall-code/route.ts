import { deviceEntrance, text } from "@/modules/devices/entrance";
import { fingerprint } from "@/modules/sign-in/server";

/** The code that the approver told the person at the device (docs/device-messages.md). */
export const POST = deviceEntrance({
  runs: "device_uninstall_code",
  needsKey: true,
  values: (message) => ({ request: message.id, code_hash: fingerprint(text(message.code) ?? "") }),
  reply: (result) => ({
    state: result.state,
    triesLeft: result.tries_left,
    codeTriesLeft: result.code_tries_left,
    waitSeconds: result.wait_seconds,
  }),
});
