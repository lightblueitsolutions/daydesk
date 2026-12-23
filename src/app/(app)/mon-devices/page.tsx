import type { Metadata } from "next";
import { Suspense } from "react";
import { getMe } from "@/modules/me/data";
import { getDevices } from "@/modules/pc-logs/data";
import type { Reader } from "@/modules/pc-logs/list";
import { DeviceLogs, DevicesHead } from "@/modules/pc-logs/devices";
import { tabOf, type DeviceTab } from "@/modules/pc-logs/logs";
import { readerOf } from "@/modules/pc-logs/reader";
import { settingsFor } from "@/modules/settings/pages";
import { firstPage } from "@/modules/sign-in/addresses";
import { NotFound } from "@/ui/not-found";
import { pageOf } from "@/ui/pager";
import { LoadingState } from "@/ui/states";

export const metadata: Metadata = { title: "Scans, USB and clipboard" };
export const instant = false;

export default async function LogPage(props: {
  searchParams: Promise<Record<"show" | "page", string | string[] | undefined>>;
}) {
  const [me, asked] = await Promise.all([getMe(), props.searchParams]);
  if (!me.rights.includes("monitoring.view")) return <NotFound home={firstPage} />;
  const page = pageOf(asked.page);
  const pages = settingsFor(me.rights).flatMap((group) => group.pages);
  return (
    <>
      <DevicesHead />
      {/* Another tab or page takes the place of this one when it is there. */}
      <Suspense fallback={<LoadingState />}>
        <List
          show={tabOf(asked.show)}
          page={page}
          reader={readerOf(me)}
          roleMaster={pages.some(({ href }) => href === "/set-roles")}
        />
      </Suspense>
    </>
  );
}

async function List({ show, ...props }: { show: DeviceTab; page: number; reader: Reader; roleMaster: boolean }) {
  return <DeviceLogs devices={await getDevices(show, props.page)} {...props} />;
}
