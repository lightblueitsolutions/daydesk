import type { Metadata } from "next";
import { Suspense } from "react";
import { RecordName } from "@/frame/record-name";
import { getMe } from "@/modules/me/data";
import { mayOpenDevices, whenOf } from "@/modules/devices/device";
import { firstPage } from "@/modules/sign-in/addresses";
import { NotFound } from "@/ui/not-found";
import { pageOf } from "@/ui/pager";
import { LoadingState } from "@/ui/states";
import { getPlace } from "./data";
import { idOf } from "./overview";
import { NoAccess, PlacePage } from "./place";

export type PlaceProps = {
  params: Promise<{ id: string }>;
  searchParams: Promise<{ page?: string | string[] }>;
};

export const metadata: Metadata = { title: "Devices by place" };

/** The page of a location, or of one area. */
export async function OnePlace({ of, params, searchParams }: PlaceProps & { of: "location" | "area" }) {
  const [me, typed, asked] = await Promise.all([getMe(), params, searchParams]);
  if (!mayOpenDevices(me.rights)) return <NotFound home={firstPage} />;
  const id = idOf(typed.id);
  if (!id) return <NoAccess />;
  return (
    <Suspense fallback={<LoadingState />}>
      <Shown of={of} id={id} page={pageOf(asked.page)} timeZone={me.time_zone} />
    </Suspense>
  );
}

async function Shown({
  of,
  id,
  page,
  timeZone,
}: {
  of: "location" | "area";
  id: string;
  page: number;
  timeZone: string;
}) {
  const place = await getPlace(of === "location" ? { location: id } : { area: id }, page);
  if (!place) return <NoAccess />;
  return (
    <>
      <RecordName name={place.area ?? place.name} />
      <PlacePage
        place={place}
        when={whenOf(new Date().toISOString(), timeZone)}
        page={page}
        path={`/${of === "location" ? "loc" : "area"}-${id}`}
      />
    </>
  );
}
