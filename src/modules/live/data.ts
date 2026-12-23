import "server-only";

import { asPerson, run } from "@/lib/database/clients";
import { fileStoreIsSetUp, viewLink } from "@/lib/file-store/store";
import type { Wall, WallPc } from "./live";

type Stored = Omit<Wall, "pcs"> & {
  pcs: (Omit<WallPc, "shot"> & {
    shot: (Omit<NonNullable<WallPc["shot"]>, "small"> & { thumb_path: string }) | null;
  })[];
};

/** The wall, with a link to each PC's last screenshot. */
export async function getWall(place: string | undefined, page: number): Promise<Wall> {
  const found = await run<Stored>(await asPerson(), "live_wall", { place: place ?? null, page });
  const ready = fileStoreIsSetUp();
  const pcs = found.pcs.map(({ shot, ...pc }): WallPc => {
    if (!shot) return { ...pc, shot };
    const { thumb_path, ...rest } = shot;
    return { ...pc, shot: { ...rest, small: ready ? viewLink(thumb_path) : null } };
  });
  return { ...found, pcs };
}
