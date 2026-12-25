import type { Metadata } from "next";
import { Suspense } from "react";
import { mayOpenDevices } from "@/modules/devices/device";
import { getMe } from "@/modules/me/data";
import { getPlacesMenu } from "@/modules/overview/data";
import { Places, PlacesHead } from "@/modules/overview/places";
import { firstPage } from "@/modules/sign-in/addresses";
import { NotFound } from "@/ui/not-found";
import { LoadingState } from "@/ui/states";

export const metadata: Metadata = { title: "Devices by place" };
export const instant = false;

export default async function PlacesPage() {
  const me = await getMe();
  if (!mayOpenDevices(me.rights)) return <NotFound home={firstPage} />;
  return (
    <>
      <PlacesHead />
      <Suspense fallback={<LoadingState />}>
        <List />
      </Suspense>
    </>
  );
}

const List = async () => <Places places={await getPlacesMenu()} />;
