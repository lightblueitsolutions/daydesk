import type { Metadata } from "next";
import { Suspense } from "react";
import { chosenDay, dateIn } from "@/modules/activity/day";
import { getMe } from "@/modules/me/data";
import { getShotsDay } from "@/modules/screenshots/data";
import { NoShots, Shots } from "@/modules/screenshots/page";
import { hourFrom, shotsPage, whoFrom } from "@/modules/screenshots/shots";
import { settingsFor } from "@/modules/settings/pages";
import { firstPage } from "@/modules/sign-in/addresses";
import { RightMissing } from "@/ui/locked";
import { NotFound } from "@/ui/not-found";
import { PageHead } from "@/ui/page";
import { LoadingState } from "@/ui/states";

export const metadata: Metadata = { title: "Screenshots" };
export const instant = false;

type Asked = Partial<Record<"who" | "day" | "hour", string | string[]>>;

export default async function ShotsPage({ searchParams }: { searchParams: Promise<Asked> }) {
  const [me, asked] = await Promise.all([getMe(), searchParams]);
  if (!me.rights.includes("monitoring.view")) return <NotFound home={firstPage} />;
  if (!me.rights.includes("screenshots.view")) {
    const pages = settingsFor(me.rights).flatMap((group) => group.pages);
    return (
      <>
        <PageHead title="Screenshots" />
        <RightMissing right="screenshots.view" roleMaster={pages.some(({ href }) => href === "/set-roles")} />
      </>
    );
  }
  // An address that nobody can have opens the first person, but one that the reader may not see says so.
  const who = whoFrom(asked.who);
  const today = dateIn(me.time_zone);
  return (
    // Not keyed: the page stays while another hour loads, and with it the button that the keyboard is on.
    <Suspense
      fallback={
        <>
          <PageHead title="Screenshots" />
          <LoadingState />
        </>
      }
    >
      <One
        who={who}
        day={chosenDay(asked.day, today)}
        hour={hourFrom(asked.hour)}
        today={today}
        mayBlur={me.super_admin}
        mayRead={me.rights.includes("screen_text.view")}
        mayExport={me.rights.includes("media.export")}
        mayRecordings={me.rights.includes("recordings.view")}
      />
    </Suspense>
  );
}

type Chosen = {
  who: string | null;
  day: string;
  hour: number | null;
  today: string;
  mayBlur: boolean;
  mayRead: boolean;
  mayExport: boolean;
  mayRecordings: boolean;
};

async function One({ who, day, hour, ...how }: Chosen) {
  const found = await getShotsDay(who, day, hour);
  if (!found) return <NotFound home={shotsPage} />;
  if (!found.who) return <NoShots />;
  return <Shots {...found} day={day} {...how} />;
}
