import "server-only";

import { asPerson, run } from "@/lib/database/clients";
import type { Base } from "@/modules/roles/rights";
import type { Connection, Entry, Filter, OthersConnection } from "./activity";

/** The person's own switch and assistants. Nothing when their role hasn't got it. */
export const getMyAi = async () =>
  run<{ is_on: boolean; connections: Connection[] } | null>(await asPerson(), "ai_mine");

export type RoleAi = { id: string; name: string; base: Base; allowed: boolean };
type AiSettings = {
  roles: RoleAi[];
  /** How many people have an assistant connected. */
  people: number;
  /** For the Super Admin only. */
  connections: OthersConnection[] | null;
};
export const getAiSettings = async () => run<AiSettings>(await asPerson(), "ai_settings");

export type ActivityPage = { rows: Entry[]; more: boolean };
export const getActivity = async (everyone: boolean, filter: Filter, page = 1, size = 50) =>
  run<ActivityPage>(await asPerson(), "ai_activity_page", {
    everyone,
    page,
    kind: filter.show === "all" ? null : filter.show,
    connection: filter.connection ?? null,
    from_day: filter.from ?? null,
    to_day: filter.to ?? null,
    per_page: size,
  });

/** Written down before the file leaves. */
export const noteActivityDownload = async () => run(await asPerson(), "ai_activity_download");

type Asks = { app: string; refused: "role" | "switch" | null; person: string; role: string; company: string };
/** What an app asks for, or nothing when it or its address isn't known. */
export const getAsks = async (app: string, back: string) =>
  run<Asks | null>(await asPerson(), "ai_asks", { app_id: app, return_to: back });
