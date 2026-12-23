import type { ReactNode } from "react";
import { weekdayOf } from "@/lib/formats";
import { dateIn } from "@/modules/activity/day";
import { getChoices, getWorkMenu, openWork } from "@/modules/work/data";
import { MyWorkHead } from "@/modules/work/mine";

export const instant = false;

/** The heading stays where it is while the list loads, or when it couldn't be loaded. */
export default async function MyWorkLayout({ children }: { children: ReactNode }) {
  const [me, menu] = await Promise.all([openWork(), getWorkMenu()]);
  if (!me || !menu) return children;
  const offered = await getChoices();
  return (
    <>
      <MyWorkHead
        day={weekdayOf(dateIn(me.time_zone))}
        open={menu.my_open_tasks}
        choices={offered.may_add ? offered : undefined}
      />
      {children}
    </>
  );
}
