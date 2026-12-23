import type { Metadata } from "next";
import { redirect } from "next/navigation";
import { getProfileList } from "@/modules/profiles/data";
import { listAddress } from "@/modules/profiles/list";
import { Profiles } from "@/modules/profiles/page";
import { openSettings } from "@/modules/settings/server";
import { pageOf } from "@/ui/pager";

export const metadata: Metadata = { title: "Productivity profiles" };
export const instant = false;

type Asked = Partial<Record<"team" | "page", string | string[]>>;

export default async function ProfilesPage({ searchParams }: { searchParams: Promise<Asked> }) {
  const [{ time_zone }, asked] = await Promise.all([openSettings("/mon-profiles"), searchParams]);
  const team = /^[\da-f-]{36}$/i.exec(String(asked.team ?? ""))?.[0];
  const page = pageOf(asked.page);
  const list = await getProfileList(team ?? null, page);
  if (!list) redirect(listAddress());
  return <Profiles list={list} team={team} page={page} timeZone={time_zone} />;
}
