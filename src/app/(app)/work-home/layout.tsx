import type { ReactNode } from "react";
import { getChoices, getWorkMenu } from "@/modules/work/data";
import { HomeHead } from "@/modules/work/home";

export const instant = false;

/** The heading stays where it is while the figures load, or when they couldn't be loaded. */
export default async function WorkHomeLayout({ children }: { children: ReactNode }) {
  const menu = await getWorkMenu();
  if (!menu) return children;
  const offered = await getChoices();
  return (
    <>
      <HomeHead projects={menu.projects} choices={offered.may_create_projects ? offered : undefined} />
      {children}
    </>
  );
}
