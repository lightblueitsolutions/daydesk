import type { Metadata } from "next";
import { AllSettings } from "@/modules/settings/home";
import { settingsFor, settingsHome } from "@/modules/settings/pages";
import { openSettings } from "@/modules/settings/server";
import { getMyCompany, getWords } from "@/modules/company/mine";

export const metadata: Metadata = { title: "Settings" };
export const instant = false;

export default async function SettingsPage() {
  const [me, company, words] = await Promise.all([openSettings(settingsHome), getMyCompany(), getWords()]);
  const groups = settingsFor(me.rights).map((group) => ({
    ...group,
    pages: group.pages.map(({ href, label, icon, about }) => ({ href, label, icon, about: about(words, me.modules) })),
  }));
  return <AllSettings company={company.name} groups={groups} />;
}
