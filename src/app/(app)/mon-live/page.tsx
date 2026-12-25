import type { Metadata } from "next";
import { Suspense } from "react";
import { getWall } from "@/modules/live/data";
import { placeFrom } from "@/modules/live/live";
import { LiveHead, LiveWall } from "@/modules/live/page";
import { getMe } from "@/modules/me/data";
import { whenOf } from "@/modules/devices/device";
import { settingsFor } from "@/modules/settings/pages";
import { firstPage } from "@/modules/sign-in/addresses";
import { RightMissing } from "@/ui/locked";
import { NotFound } from "@/ui/not-found";
import { PageHead } from "@/ui/page";
import { pageOf } from "@/ui/pager";
import { LoadingState } from "@/ui/states";

export const metadata: Metadata = { title: "Live view" };
export const instant = false;

type Asked = Partial<Record<"place" | "page", string | string[]>>;

export default async function LivePage({ searchParams }: { searchParams: Promise<Asked> }) {
  const [me, asked] = await Promise.all([getMe(), searchParams]);
  if (!me.rights.includes("monitoring.view")) return <NotFound home={firstPage} />;
  if (!me.rights.includes("live.start")) {
    const pages = settingsFor(me.rights).flatMap((group) => group.pages);
    return (
      <>
        <PageHead title="Live view" description="Real video of a device screen, on demand." />
        <RightMissing right="live.start" roleMaster={pages.some(({ href }) => href === "/set-roles")} />
      </>
    );
  }
  return (
    <Suspense
      fallback={
        <>
          <LiveHead />
          <LoadingState />
        </>
      }
    >
      <Wall place={placeFrom(asked.place)} page={pageOf(asked.page)} timeZone={me.time_zone} />
    </Suspense>
  );
}

async function Wall({ place, page, timeZone }: { place?: string; page: number; timeZone: string }) {
  const wall = await getWall(place, page);
  // One wall for as long as the page is open: an open window mustn't close when the wall is fetched again.
  return <LiveWall wall={wall} when={whenOf(new Date().toISOString(), timeZone)} place={place} page={page} />;
}
