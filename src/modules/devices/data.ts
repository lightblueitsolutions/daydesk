import "server-only";

import { asPerson, run } from "@/lib/database/clients";
import {
  startOfDay,
  whenOf,
  type Choices,
  type Filter,
  type DeviceHistory,
  type DevicePage,
  type DevicesPage,
} from "./device";

/** The devices the signed-in person may see, 50 at a time: new ones without a place first, then by location. */
export const getDevices = async (show: Filter, page: number) =>
  run<DevicesPage>(await asPerson(), "devices_page", { show, page });

/** One device by its number. Nothing when the person may not see it. */
export async function getDevice(number: string, timeZone: string) {
  const person = await asPerson();
  const when = whenOf(new Date().toISOString(), timeZone);
  const device = await run<DevicePage | null>(person, "device_page", {
    device_number: number,
    today: startOfDay(when).toISOString(),
  });
  // For the minutes in which the database doesn't tell these yet.
  const untold = { type: "computer", system: "windows", formSet: null, description: null } as const;
  return device && { device: { ...untold, ...device }, when };
}

/** Who had a device and when. Nothing when the person may not see it. */
export const getDeviceHistory = async (number: string) =>
  run<DeviceHistory | null>(await asPerson(), "device_history", { device_number: number });

/** The people and areas that a device can be given, for someone who may set devices up. */
export const getChoices = async () => run<Choices>(await asPerson(), "device_choices");

/** How many devices need someone to set them up or find them a seat, for the menu. */
export async function countDevicesToSettle() {
  const person = await asPerson();
  // Without an answer the menu shows no number. A page that needs the devices says so itself.
  const { count } = await person
    .from("devices")
    .select("id", { count: "exact", head: true })
    .neq("seat_state", "ok")
    .is("removed_at", null);
  return count ?? 0;
}
