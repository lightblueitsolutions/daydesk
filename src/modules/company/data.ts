import "server-only";

import { asPerson, read } from "@/lib/database/clients";

export type Company = {
  name: string;
  short_name: string;
  org_id: string;
  gstin: string | null;
  time_zone: string;
  created_at: string;
};
export type HeadOffice = { address: string | null; phone: string | null };

/** The company, and its first location, which is its registered address. */
export async function getCompany() {
  const person = await asPerson();
  const [company, places] = await Promise.all([
    read<Company>(person.from("entities").select("name, short_name, org_id, gstin, time_zone, created_at").single()),
    read<HeadOffice[]>(
      person
        .from("locations")
        .select("address, phone")
        .eq("is_active", true)
        .order("created_at")
        .order("name")
        .limit(1),
    ),
  ]);
  return { company, office: places[0] };
}
