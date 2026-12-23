import type { Metadata } from "next";
import { getCaptureSwitches } from "@/modules/capture/data";
import { getDefaults } from "@/modules/defaults/data";
import { CompanyDefaults } from "@/modules/defaults/page";
import { openSettings } from "@/modules/settings/server";

export const metadata: Metadata = { title: "Company settings" };
export const instant = false;

export default async function CompanyPage() {
  const { may } = await openSettings("/set-company");
  const [defaults, switches] = await Promise.all([
    getDefaults(),
    may("capture.view") ? getCaptureSwitches() : undefined,
  ]);
  return (
    <CompanyDefaults
      defaults={defaults}
      mayChange={may("company.manage")}
      liveSound={switches && { isOn: switches.live_sound, mayChange: may("capture.manage") }}
    />
  );
}
