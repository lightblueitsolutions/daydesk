import type { Metadata } from "next";
import { AllSettings } from "@/modules/settings/home";
import { settingsFor, settingsHome } from "@/modules/settings/pages";
import { openSettings } from "@/modules/settings/server";
import { getWords } from "@/modules/words/data";

export const metadata: Metadata = { title: "Settings" };
export const instant = false;

export default async function SettingsPage() {
  const [me, words] = await Promise.all([openSettings(settingsHome), getWords()]);
  const groups = settingsFor(me.rights).map((group) => ({
    ...group,
    pages: group.pages.map(({ href, label, icon, about }) => ({ href, label, icon, about: about(words) })),
  }));
  return <AllSettings company={me.company} groups={groups} />;
}
