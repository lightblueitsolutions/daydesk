import { fileStoreIsSetUp } from "@/lib/file-store/store";
import { programFile } from "@/lib/program";
import { deviceEntrance } from "@/modules/devices/entrance";

/** Asks where a newer version of the program is, for a device that was told to update (docs/device-messages.md). */
export const POST = deviceEntrance({
  runs: "device_update_link",
  needsKey: true,
  isReady: fileStoreIsSetUp,
  values: (message) => ({ program_version: message.version }),
  reply: async ({ version }) => (await programFile(version as string)) ?? {},
});
