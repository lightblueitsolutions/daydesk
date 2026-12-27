import { Readable } from "node:stream";
import type { NextRequest } from "next/server";
import { DatabaseRefusal } from "@/lib/database/clients";
import { getWords } from "@/modules/company/mine";
import { getSheet, sheetFile } from "@/modules/profiles/sheet";
import { typeOf } from "@/modules/reports/file";
import { failed } from "@/modules/sign-in/server";

const notFound = () => new Response("Not found", { status: 404 });

/** A file name as a head can carry it (RFC 5987). */
const inHead = (name: string) =>
  encodeURIComponent(name).replace(/['()*]/g, (sign) => `%${sign.charCodeAt(0).toString(16)}`);

/** The spreadsheet that comes filled, for one line of the page or for all of them side by side. */
export async function GET(request: NextRequest) {
  try {
    const sheet = await getSheet(request.nextUrl.searchParams.get("for") ?? "all", await getWords());
    if (!sheet) return notFound();
    const name = sheet.key === "all" ? "side by side" : sheet.columns[0]!.head;
    const file = Readable.from(sheetFile(sheet), { objectMode: false });
    return new Response(Readable.toWeb(file) as ReadableStream, {
      headers: {
        "content-type": typeOf("xlsx"),
        // The plain name is for browsers that don't read the other one.
        "content-disposition": `attachment; filename="productivity.xlsx"; filename*=UTF-8''${inHead(`Productivity, ${name}.xlsx`.replace(/[\\/:*?"<>|]/g, " "))}`,
        "cache-control": "no-store",
      },
    });
  } catch (error) {
    if (error instanceof DatabaseRefusal && (error.code === "forbidden" || error.status === 401)) return notFound();
    failed(error, "");
    return new Response("Couldn't make the file. Try again.", { status: 500 });
  }
}
