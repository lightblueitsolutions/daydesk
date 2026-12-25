import { deviceEntrance, text } from "@/modules/devices/entrance";
import { sendCodeAfter } from "@/modules/uninstall/code";

type Reply = { state: string; tries_left?: number; wait_seconds?: number; request?: string };

/** Someone at the device wants to remove DayDesk, and typed an approver's User ID (docs/device-messages.md). */
export const POST = deviceEntrance({
  runs: "device_uninstall_request",
  needsKey: true,
  values: (message) => ({
    request: message.id,
    approver_number: text(message.approver),
    asked_at: message.at,
    offline: message.offline === true,
  }),
  reply: async (result, { id }) => {
    const { state, tries_left: triesLeft, wait_seconds: waitSeconds, request: approved } = result as Reply;
    return {
      state: state === "code_sent" && !(await sendCodeAfter(id as string)) ? "not_sent" : state,
      triesLeft,
      waitSeconds,
      id: approved,
    };
  },
});
