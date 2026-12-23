import type { Metadata } from "next";
import { getCaptureSettings } from "@/modules/capture/data";
import { CaptureSettingsPage } from "@/modules/capture/settings";
import { openSettings } from "@/modules/settings/server";

export const metadata: Metadata = { title: "Capture settings" };
export const instant = false;

export default async function CapturePage() {
  await openSettings("/mon-capture");
  return <CaptureSettingsPage {...await getCaptureSettings()} />;
}
