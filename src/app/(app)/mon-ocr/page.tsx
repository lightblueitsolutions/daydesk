import type { Metadata } from "next";
import { Suspense, type ComponentProps } from "react";
import { dateIn } from "@/modules/activity/day";
import { getMe } from "@/modules/me/data";
import { mayOpenDevices } from "@/modules/devices/device";
import { findText } from "@/modules/screen-text/data";
import { Results, ScreenTextHead, SearchBox } from "@/modules/screen-text/page";
import { settingsFor } from "@/modules/settings/pages";
import { firstPage } from "@/modules/sign-in/addresses";
import { RightMissing } from "@/ui/locked";
import { NotFound } from "@/ui/not-found";
import { PageHead } from "@/ui/page";
import { pageOf } from "@/ui/pager";
import { LoadingState } from "@/ui/states";

export const metadata: Metadata = { title: "Screen text" };
export const instant = false;

type Asked = Partial<Record<"q" | "page", string | string[]>>;

export default async function ScreenTextPage({ searchParams }: { searchParams: Promise<Asked> }) {
  const [{ rights, time_zone }, asked] = await Promise.all([getMe(), searchParams]);
  if (!rights.includes("monitoring.view")) return <NotFound home={firstPage} />;
  if (!rights.includes("screen_text.view")) {
    const pages = settingsFor(rights).flatMap((group) => group.pages);
    return (
      <>
        <PageHead title="Screen text" />
        <RightMissing right="screen_text.view" roleMaster={pages.some(({ href }) => href === "/set-roles")} />
      </>
    );
  }
  const words = String(asked.q ?? "")
    .trim()
    .slice(0, 200);
  const page = pageOf(asked.page);
  return (
    <>
      <ScreenTextHead />
      <div className="stack">
        <SearchBox words={words} />
        {words && (
          <Suspense key={`${words} ${page}`} fallback={<LoadingState />}>
            <List
              words={words}
              page={page}
              today={dateIn(time_zone)}
              timeZone={time_zone}
              opens={{
                devices: mayOpenDevices(rights),
                screenshots: rights.includes("screenshots.view"),
                recordings: rights.includes("recordings.view"),
              }}
            />
          </Suspense>
        )}
      </div>
    </>
  );
}

const List = async (props: Pick<ComponentProps<typeof Results>, "words" | "page" | "today" | "timeZone" | "opens">) => (
  <Results {...await findText(props.words, props.page)} {...props} />
);
