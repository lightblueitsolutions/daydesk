import type { Metadata } from "next";
import { redirect } from "next/navigation";
import { Suspense } from "react";
import { getMyAlerts } from "@/modules/alerts/data";
import { MyAlerts, MyAlertsHead } from "@/modules/alerts/mine";
import { getMe } from "@/modules/me/data";
import { whenOf, type When } from "@/modules/devices/device";
import { firstPage } from "@/modules/sign-in/addresses";
import { pageOf } from "@/ui/pager";
import { LoadingState } from "@/ui/states";

export const metadata: Metadata = { title: "My alerts" };
export const instant = false;

export default async function MyAlertsPage({ searchParams }: PageProps<"/me-alerts">) {
  const [{ my_day, time_zone }, asked] = await Promise.all([getMe(), searchParams]);
  // In Background mode nothing is said about it (03-screens.md section 6).
  if (!my_day) redirect(firstPage);
  const page = pageOf(asked.page);
  return (
    <>
      <MyAlertsHead />
      <Suspense key={page} fallback={<LoadingState />}>
        <Mine page={page} when={whenOf(new Date().toISOString(), time_zone)} />
      </Suspense>
    </>
  );
}

const Mine = async (shown: { page: number; when: When }) => <MyAlerts {...await getMyAlerts(shown.page)} {...shown} />;
