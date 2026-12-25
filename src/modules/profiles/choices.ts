import { deviceUses } from "@/modules/rules/rules";
import type { DeviceChoice } from "./list";

/** The devices to pick from, each with what tells it from the others. */
export const deviceChoices = (devices: DeviceChoice[] | null = []) =>
  (devices ?? []).map(({ id, number, windows_name, device_use, area }) => ({
    id,
    number,
    more: [windows_name, deviceUses[device_use], area].filter(Boolean).join(" · "),
  }));
