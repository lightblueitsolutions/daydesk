import type { Metadata } from "next";
import { Suspense } from "react";
import { RecordName } from "@/frame/record-name";
import { getPersonDay } from "@/modules/activity/data";
import { backToPeople, chosenDay, dateIn, latestDay, userNumber } from "@/modules/activity/day";
import { PersonDay } from "@/modules/activity/person";
import { getMe } from "@/modules/me/data";
import { whenOf } from "@/modules/devices/device";
import { firstPage } from "@/modules/sign-in/addresses";
import { NotFound } from "@/ui/not-found";
import { PageHead } from "@/ui/page";
import { LoadingState } from "@/ui/states";

type Props = { params: Promise<{ number: string }>; searchParams: Promise<{ day?: string | string[] }> };

// A name in the title would also stand in the browser's history, on a device that others may use.
export const metadata: Metadata = { title: "Person" };
export const instant = false;

/** Opened as /person-40128301 (next.config.ts). */
export default async function PersonPage({ params, searchParams }: Props) {
  const [me, typed, asked] = await Promise.all([getMe(), params, searchParams]);
  if (!me.rights.includes("monitoring.view")) return <NotFound home={firstPage} />;
  const number = userNumber(typed.number);
  if (!number) return <NotFound home={backToPeople().href} />;
  const today = latestDay(asked.day, dateIn(me.time_zone));
  const day = chosenDay(asked.day, today);
  return (
    // Not keyed by day: the page stays while another day loads, and with it the picker that the keyboard is on.
    <Suspense
      fallback={
        <>
          <PageHead back={backToPeople(day)} title="Person" />
          <LoadingState />
        </>
      }
    >
      <One
        number={number}
        day={day}
        today={today}
        timeZone={me.time_zone}
        opensShots={me.rights.includes("screenshots.view")}
        mayDownload={me.rights.includes("reports.view")}
        opensProfiles={me.rights.includes("profiles.view")}
      />
    </Suspense>
  );
}

type Asked = {
  number: string;
  day: string;
  today: string;
  timeZone: string;
  opensShots: boolean;
  mayDownload: boolean;
  opensProfiles: boolean;
};

async function One({ number, timeZone, ...shown }: Asked) {
  const person = await getPersonDay(number, shown.day);
  if (!person) return <NotFound home={backToPeople().href} />;
  return (
    <>
      <RecordName name={person.name} />
      <PersonDay person={person} {...shown} when={whenOf(new Date().toISOString(), timeZone)} />
    </>
  );
}
