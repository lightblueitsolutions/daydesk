import type { Metadata } from "next";
import { openSettings } from "@/modules/settings/server";
import { getShifts } from "@/modules/shifts/data";
import { ShiftsAndBreaks } from "@/modules/shifts/page";

export const metadata: Metadata = { title: "Shifts and breaks" };
export const instant = false;

export default async function ShiftsPage() {
  await openSettings("/mon-shifts");
  return <ShiftsAndBreaks {...await getShifts()} />;
}
