import "server-only";

import { dateIn } from "@/modules/activity/day";
import type { Me } from "@/modules/me/data";
import { mayOpenDevices } from "@/modules/devices/device";
import type { Reader } from "./list";

/** What the lists have to know of who reads them. */
export const readerOf = ({ rights, time_zone }: Pick<Me, "rights" | "time_zone">): Reader => ({
  today: dateIn(time_zone),
  opens: { devices: mayOpenDevices(rights), company: rights.includes("company.view") },
});
