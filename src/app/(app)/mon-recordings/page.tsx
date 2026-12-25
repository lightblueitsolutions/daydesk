import type { Metadata } from "next";
import { Suspense } from "react";
import { dateIn } from "@/modules/activity/day";
import { getMe } from "@/modules/me/data";
import { getClips } from "@/modules/recordings/data";
import { Recordings, RecordingsHead } from "@/modules/recordings/page";
import { getKeptFor } from "@/modules/retention/data";
import { periodWords } from "@/modules/retention/retention";
import { settingsFor } from "@/modules/settings/pages";
import { firstPage } from "@/modules/sign-in/addresses";
import { RightMissing } from "@/ui/locked";
import { NotFound } from "@/ui/not-found";
import { PageHead } from "@/ui/page";
import { pageOf } from "@/ui/pager";
import { LoadingState } from "@/ui/states";

export const metadata: Metadata = { title: "Recordings" };
export const instant = false;

type Asked = { page?: string | string[] };

export default async function RecordingsPage({ searchParams }: { searchParams: Promise<Asked> }) {
  const [{ rights, time_zone }, asked] = await Promise.all([getMe(), searchParams]);
  if (!rights.includes("monitoring.view")) return <NotFound home={firstPage} />;
  if (!rights.includes("recordings.view")) {
    const pages = settingsFor(rights).flatMap((group) => group.pages);
    return (
      <>
        <PageHead title="Recordings" />
        <RightMissing right="recordings.view" roleMaster={pages.some(({ href }) => href === "/set-roles")} />
      </>
    );
  }
  const page = pageOf(asked.page);
  return (
    <>
      <RecordingsHead kept={periodWords(await getKeptFor("recording"))} />
      <Suspense key={page} fallback={<LoadingState />}>
        <List
          page={page}
          today={dateIn(time_zone)}
          opensDevices={rights.includes("devices.view")}
          opensRules={rights.includes("rules.view")}
          mayExport={rights.includes("media.export")}
        />
      </Suspense>
    </>
  );
}

const List = async (props: {
  page: number;
  today: string;
  opensDevices: boolean;
  opensRules: boolean;
  mayExport: boolean;
}) => <Recordings {...await getClips(props.page)} {...props} />;
