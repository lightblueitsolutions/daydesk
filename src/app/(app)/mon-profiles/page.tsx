import type { Metadata } from "next";
import { redirect } from "next/navigation";
import { getUsers } from "@/modules/people/data";
import { getProfile, getProfiles, getRequests, getUnlisted } from "@/modules/profiles/data";
import { profileAddress, profilesPage } from "@/modules/profiles/list";
import { Profiles } from "@/modules/profiles/list-page";
import { deviceChoices } from "@/modules/profiles/choices";
import { openSettings } from "@/modules/settings/server";
import { pageOf } from "@/ui/pager";

export const metadata: Metadata = { title: "Productivity profiles" };
export const instant = false;

type Asked = Partial<Record<"list" | "team" | "find" | "page", string | string[]>>;

export default async function ProfilesPage({ searchParams }: { searchParams: Promise<Asked> }) {
  const [me, asked] = await Promise.all([openSettings(profilesPage), searchParams]);
  // Until 25 December 2026 each list was opened here. A team's list became a profile with the same ID.
  const before = /^[\da-f-]{36}$/i.exec(String(asked.list ?? asked.team ?? ""))?.[0];
  if (before) redirect(profileAddress(before));
  const find = typeof asked.find === "string" ? asked.find.trim().slice(0, 80) : "";
  const page = pageOf(asked.page);
  const mayChange = me.may("profiles.manage");
  const [profiles, requests, unlisted, users, blank] = await Promise.all([
    getProfiles(),
    getRequests(),
    mayChange ? getUnlisted(find, page) : undefined,
    mayChange && me.may("masters.view") ? getUsers() : [],
    mayChange ? getProfile("new") : undefined,
  ]);
  return (
    <Profiles
      page={profiles}
      requests={requests}
      timeZone={me.time_zone}
      tools={
        unlisted && {
          ...{ unlisted, find, page },
          people: users.filter(({ status }) => status !== "deactivated"),
          devices: deviceChoices(blank?.devices),
        }
      }
    />
  );
}
