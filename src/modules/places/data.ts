import "server-only";

import { asPerson, run } from "@/lib/database/clients";

export type Area = { id: string; name: string; devices: number; people: number };
export type Place = {
  id: string;
  name: string;
  short_name: string;
  code: string;
  city: string | null;
  address: string | null;
  phone: string | null;
  time_zone: string;
  /** What the person who asks can see there. */
  devices: number;
  people: number;
  areas: Area[];
};

export const getPlaces = async () => run<Place[]>(await asPerson(), "places_list");
