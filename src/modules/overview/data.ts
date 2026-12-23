import "server-only";

import * as Sentry from "@sentry/nextjs";
import { asPerson, run, sessionEnded } from "@/lib/database/clients";
import type { Board, MyDay, Place, PlacesMenu, Summary } from "./overview";

/** How a day went for everyone the signed-in person may see, or for one team. */
export const getSummary = async (day: string, team: string | undefined, page: number) =>
  run<Summary>(await asPerson(), "summary_day", { on_day: day, in_team: team ?? null, page });

export const getBoard = async (place: string | undefined, page: number) =>
  run<Board>(await asPerson(), "now_board", { in_location: place ?? null, page });

/** A location, or the one of an area with that area alone. Nothing when the person sees none of it. */
export const getPlace = async (at: { location: string } | { area: string }, page: number) =>
  run<Place | null>(await asPerson(), "place_page", {
    in_location: "location" in at ? at.location : null,
    in_area: "area" in at ? at.area : null,
    page,
  });

/** The locations and areas in the menu. A page never fails with them. */
export const getPlacesMenu = async () =>
  run<PlacesMenu>(await asPerson(), "places_menu").catch((error) => {
    if (!sessionEnded(error)) Sentry.captureException(error);
    return [];
  });

/** The signed-in person's own days. Nothing when My Day isn't for them. */
export const getMyDay = async () => run<MyDay | null>(await asPerson(), "my_day");
