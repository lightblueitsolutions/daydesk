import "server-only";

import { asPerson, run } from "@/lib/database/clients";
import { fileStoreIsSetUp, viewLink } from "@/lib/file-store/store";
import type { Wall, WallDevice } from "./live";

type Stored = Omit<Wall, "devices"> & {
  devices: (Omit<WallDevice, "shot"> & {
    shot: (Omit<NonNullable<WallDevice["shot"]>, "small"> & { thumb_path: string }) | null;
  })[];
};

/** The wall, with a link to each device's last screenshot. */
export async function getWall(place: string | undefined, page: number): Promise<Wall> {
  const found = await run<Stored>(await asPerson(), "live_wall", { place: place ?? null, page });
  const ready = fileStoreIsSetUp();
  const devices = found.devices.map(({ shot, ...device }): WallDevice => {
    if (!shot) return { ...device, shot };
    const { thumb_path, ...rest } = shot;
    return { ...device, shot: { ...rest, small: ready ? viewLink(thumb_path) : null } };
  });
  return { ...found, devices };
}
