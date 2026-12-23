import { deviceEntrance, text } from "@/modules/devices/entrance";

/** Each minute a PC says it is on. It gets server time, and its settings when they changed. */
export const POST = deviceEntrance({
  runs: "device_check_in",
  needsKey: true,
  values: (message) => ({
    settings_version: message.settingsVersion,
    program_version: text(message.programVersion),
    pc_clock: message.pcClock,
    account: message.account,
  }),
  reply: (result) => ({
    serverTime: result.server_time,
    settings: result.settings,
    ...(result.commands !== undefined && { commands: result.commands }),
  }),
});
