import { Readable } from "node:stream";
import type { NextRequest } from "next/server";
import { DatabaseRefusal } from "@/lib/database/clients";
import { getWords } from "@/modules/company/mine";
import { getPlaces } from "@/modules/places/data";
import { getProfile } from "@/modules/profiles/data";
import { profileSheet } from "@/modules/profiles/sheet";
import { templates } from "@/modules/profiles/templates";
import { typeOf } from "@/modules/reports/file";
import { failed } from "@/modules/sign-in/server";
import { getTeams } from "@/modules/teams/data";

const notFound = () => new Response("Not found", { status: 404 });

/** The spreadsheet to fill in: empty, or with a template in it. */
export async function GET(request: NextRequest) {
  const asked = request.nextUrl.searchParams.get("template");
  const template = templates.find(({ id }) => id === asked);
  if (asked && !template) return notFound();
  try {
    const page = await getProfile("new");
    if (!page?.may_change) return notFound();
    const [words, places, teams] = await Promise.all([getWords(), getPlaces(), getTeams()]);
    const known = { places, teams, devices: page.devices ?? [], categories: page.categories.map(({ name }) => name) };
    const file = Readable.from(profileSheet(words, known, template), { objectMode: false });
    return new Response(Readable.toWeb(file) as ReadableStream, {
      headers: {
        "content-type": typeOf("xlsx"),
        "content-disposition": `attachment; filename="daydesk-productivity-profiles${template ? `-${template.id}` : ""}.xlsx"`,
        "cache-control": "no-store",
      },
    });
  } catch (error) {
    if (error instanceof DatabaseRefusal && (error.code === "forbidden" || error.status === 401)) return notFound();
    failed(error, "");
    return new Response("Couldn't make the file. Try again.", { status: 500 });
  }
}
