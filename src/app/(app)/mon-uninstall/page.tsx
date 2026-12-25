import type { Metadata } from "next";
import { Suspense, type ComponentProps } from "react";
import { getMe } from "@/modules/me/data";
import { whenOf } from "@/modules/devices/device";
import { firstPage } from "@/modules/sign-in/addresses";
import { getUninstallRequests } from "@/modules/uninstall/data";
import { UninstallHead, UninstallList } from "@/modules/uninstall/page";
import { mayOpenUninstall } from "@/modules/uninstall/uninstall";
import { NotFound } from "@/ui/not-found";
import { pageOf } from "@/ui/pager";
import { LoadingState } from "@/ui/states";

export const metadata: Metadata = { title: "Uninstall requests" };
export const instant = false;

export default async function UninstallPage({ searchParams }: { searchParams: Promise<{ page?: string | string[] }> }) {
  const [{ rights, time_zone }, asked] = await Promise.all([getMe(), searchParams]);
  if (!mayOpenUninstall(rights)) return <NotFound home={firstPage} />;
  const page = pageOf(asked.page);
  return (
    <>
      <UninstallHead />
      <Suspense key={page} fallback={<LoadingState />}>
        <List
          page={page}
          when={whenOf(new Date().toISOString(), time_zone)}
          mayApprove={rights.includes("uninstall.approve")}
        />
      </Suspense>
    </>
  );
}

const List = async (props: Pick<ComponentProps<typeof UninstallList>, "page" | "when" | "mayApprove">) => (
  <UninstallList {...await getUninstallRequests(props.page)} {...props} />
);
