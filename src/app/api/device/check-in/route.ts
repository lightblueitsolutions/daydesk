import { relayServers } from "@/lib/relay";
import { wakeAddress } from "@/lib/wake";
import { onTheDevice, type AlertFacts } from "@/modules/alerts/alerts";
import { deviceEntrance, text } from "@/modules/devices/entrance";
import type { OwnWord } from "@/modules/words/words";

type Command = { name: string; offer?: string };

/** The device gets a password of its own for the relay, with an offer that it hasn't answered yet, and the words of an alert. */
const complete = async (command: Command) => {
  if (command.name === "alert") return onTheDevice(command as Command & AlertFacts & { id: string; words: OwnWord[] });
  return command.name === "live_start" && command.offer ? { ...command, servers: await relayServers() } : command;
};

/** Each minute a device says it is on. It gets server time, and its settings when they changed. */
export const POST = deviceEntrance({
  runs: "device_check_in",
  needsKey: true,
  values: (message) => ({
    settings_version: message.settingsVersion,
    program_version: text(message.programVersion),
    device_clock: message.pcClock,
    account: message.account,
    unsent_since: message.unsentSince,
    // Older programs don't say it. Their notice can't tell whose device it is.
    ...(message.tellsOwner !== undefined && { tells_owner: message.tellsOwner }),
  }),
  reply: async (result) => ({
    serverTime: result.server_time,
    wakeChannel: result.wake_channel,
    wakeAddress: wakeAddress(),
    settings: result.settings,
    // Only for a device with a rule that asks for it.
    ...(result.timer_running != null && { timerRunning: result.timer_running }),
    // The same: what a profile says can have changed, so the device asks again.
    ...(result.profile_version != null && { profileVersion: result.profile_version }),
    ...(result.commands !== undefined && {
      commands: await Promise.all((result.commands as Command[]).map(complete)),
    }),
  }),
});
