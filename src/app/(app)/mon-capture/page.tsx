import type { Metadata } from "next";
import { getCaptureSettings, getCaptureSwitches } from "@/modules/capture/data";
import { CaptureSettingsPage } from "@/modules/capture/settings";
import { openSettings } from "@/modules/settings/server";

export const metadata: Metadata = { title: "Capture settings" };
export const instant = false;

export default async function CapturePage() {
  await openSettings("/mon-capture");
  const [settings, switches] = await Promise.all([getCaptureSettings(), getCaptureSwitches()]);
  return <CaptureSettingsPage {...settings} liveSound={switches.live_sound} />;
}
