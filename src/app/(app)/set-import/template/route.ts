import { Readable } from "node:stream";
import type { NextRequest } from "next/server";
import { DatabaseRefusal } from "@/lib/database/clients";
import { getWords } from "@/modules/company/mine";
import { getImports } from "@/modules/import/data";
import { aboutKinds, kindNamed } from "@/modules/import/kinds";
import { templateFile } from "@/modules/import/template";
import { getMe } from "@/modules/me/data";
import { typeOf } from "@/modules/reports/file";
import { failed } from "@/modules/sign-in/server";

const notFound = () => new Response("Not found", { status: 404 });

/** The spreadsheet to fill, with the company's own words in its first row. */
export async function GET(request: NextRequest) {
  const kind = kindNamed(request.nextUrl.searchParams.get("kind"));
  if (!kind) return notFound();
  try {
    if (!(await getImports()).includes(kind)) return notFound();
    const [words, { modules }] = await Promise.all([getWords(), getMe()]);
    const about = aboutKinds(words, modules)[kind];
    const file = Readable.from(templateFile(about), { objectMode: false });
    return new Response(Readable.toWeb(file) as ReadableStream, {
      headers: {
        "content-type": typeOf("xlsx"),
        "content-disposition": `attachment; filename="daydesk-${kind}.xlsx"`,
        "cache-control": "no-store",
      },
    });
  } catch (error) {
    if (error instanceof DatabaseRefusal && (error.code === "forbidden" || error.status === 401)) return notFound();
    failed(error, "");
    return new Response("Couldn't make the file. Try again.", { status: 500 });
  }
}
