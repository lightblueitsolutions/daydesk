import type { Metadata } from "next";
import { timeZones } from "@/lib/time-zones";
import { getPlaces } from "@/modules/places/data";
import { Places } from "@/modules/places/panels";
import { openSettings } from "@/modules/settings/server";

export const metadata: Metadata = { title: "Location Master" }; // words-ok: menu label
export const instant = false;

export default async function LocationsPage() {
  const me = await openSettings("/set-locations");
  return <Places places={await getPlaces()} zones={timeZones} mayChange={me.may("masters.manage")} />;
}
