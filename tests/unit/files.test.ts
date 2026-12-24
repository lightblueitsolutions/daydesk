import { execFileSync } from "node:child_process";
import { mkdtempSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { getDocument } from "pdfjs-dist/legacy/build/pdf.mjs";
import readExcelFile from "read-excel-file/node";
import { expect, test } from "vitest";
import type { Cell } from "../../src/lib/files/cell";
import sharp from "sharp";
import { contactSheet } from "../../src/lib/files/contact-sheet";
import { excelFile } from "../../src/lib/files/excel";
import { pdfFile } from "../../src/lib/files/pdf";
import { zipFile } from "../../src/lib/files/zip";
import { moment } from "../../src/modules/reports/columns";

async function* each<T>(all: Iterable<T>) {
  yield* all;
}
async function whole(file: AsyncIterable<Uint8Array>) {
  const parts: Uint8Array[] = [];
  for await (const part of file) parts.push(part);
  return Buffer.concat(parts);
}
const words = (text: string): Cell => ({ words: text });

test("a zip file holds what went in, with its names", async () => {
  const file = await whole(
    zipFile(
      each([
        { name: "a/नाम.txt", parts: each(["Hello ", Buffer.from("there"), "!".repeat(100_000)]) },
        { name: "empty.txt", parts: each<string>([]) },
        { name: "packed.jpg", parts: each(["Hello ", "!".repeat(100_000)]), packed: true },
      ]),
    ),
  );
  const place = join(mkdtempSync(join(tmpdir(), "zip-")), "file.zip");
  writeFileSync(place, file);
  const read =
    "import sys,zipfile,json;z=zipfile.ZipFile(sys.argv[1]);assert z.testzip() is None;" +
    "print(json.dumps([[n,z.read(n).decode()[:12],len(z.read(n))] for n in z.namelist()]))";
  expect(JSON.parse(execFileSync("python3", ["-I", "-c", read, place], { encoding: "utf8" }))).toEqual([
    ["a/नाम.txt", "Hello there!", 100_011],
    ["empty.txt", "", 0],
    ["packed.jpg", "Hello !!!!!!", 100_006],
  ]);
  // What is packed already is only copied: to press it again takes time and saves nothing.
  expect(file.length).toBeGreaterThan(100_000);
  expect(file.length).toBeLessThan(102_000);
});

const columns = [
  { head: "Person", width: 24 },
  { head: "Worked", width: 10 },
];
const sheet = (name: string, rows: Cell[][]) => ({ name, columns, rows: each(rows) });

test("an Excel file has its heads, real numbers and texts that never run", async () => {
  const file = await whole(
    excelFile([
      sheet("Attendance", [
        [words('Asha <&> "Rao"'), { words: "7h 30m", value: 0.3125, format: '[h]"h "mm"m"' }],
        [words("=1+1"), { words: "—" }],
        [words(" two  spaces\u0007 "), { words: "3", value: 3, format: "0" }],
      ]),
      sheet("About", [[words("Made"), words("today")]]),
    ]),
  );
  const [first] = (await readExcelFile(file)).map(({ data }) => data);
  expect(first).toEqual([
    ["Person", "Worked"],
    // A length of time is read as a moment of Excel's first day.
    ['Asha <&> "Rao"', new Date("1899-12-31T07:30:00Z")],
    ["=1+1", "—"],
    [expect.stringMatching(/two {2}spaces/), 3],
  ]);
});

test("an Excel file with more rows than a sheet can hold goes on in the next one", async () => {
  const file = await whole(
    excelFile(
      [
        sheet(
          "Rows",
          [1, 2, 3, 4, 5].map((n) => [words(`${n}`), words("x")]),
        ),
      ],
      { most: 2 },
    ),
  );
  const place = join(mkdtempSync(join(tmpdir(), "xlsx-")), "file.xlsx");
  writeFileSync(place, file);
  const list = "import sys,zipfile;print(zipfile.ZipFile(sys.argv[1]).read('xl/workbook.xml').decode())";
  const book = execFileSync("python3", ["-I", "-c", list, place], { encoding: "utf8" });
  expect([...book.matchAll(/<sheet name="([^"]+)"/g)].map((match) => match[1])).toEqual(["Rows", "Rows 2", "Rows 3"]);
});

test("a sheet's name is one that Excel accepts", async () => {
  const file = await whole(excelFile([sheet("Job/Order: a very long name of a customer's", [])]));
  const place = join(mkdtempSync(join(tmpdir(), "xlsx-")), "file.xlsx");
  writeFileSync(place, file);
  const list = "import sys,zipfile;print(zipfile.ZipFile(sys.argv[1]).read('xl/workbook.xml').decode())";
  const book = execFileSync("python3", ["-I", "-c", list, place], { encoding: "utf8" });
  const name = /<sheet name="([^"]+)"/.exec(book)![1]!.replaceAll("&apos;", "'");
  expect(name.length).toBeLessThanOrEqual(31);
  expect(name).not.toMatch(/[[\]:*?/\\]/);
});

async function pagesOf(file: Buffer) {
  const document = await getDocument({ data: new Uint8Array(file), useSystemFonts: false, verbosity: 0 }).promise;
  const pages: string[] = [];
  for (let number = 1; number <= document.numPages; number++) {
    const { items } = await (await document.getPage(number)).getTextContent();
    pages.push(
      items
        .map((item) => ("str" in item ? item.str : ""))
        .join("|")
        .replace(/\|+/g, "|"),
    );
  }
  return pages;
}

test("a PDF has its title, and the heads of the columns on every page", async () => {
  const rows = Array.from({ length: 120 }, (_, n) => [words(`Person ${n + 1}`), { words: `₹${n}`, value: n }]);
  const file = await whole(
    pdfFile({
      title: "Attendance",
      lines: ["15–21 Dec 2026"],
      columns: [{ head: "Person" }, { head: "Used", number: true }],
      rows: each(rows),
      foot: "Demo Exports",
    }),
  );
  const pages = await pagesOf(file);
  expect(pages.length).toBeGreaterThan(2);
  expect(pages[0]).toContain("Attendance");
  expect(pages[0]).toContain("15–21 Dec 2026");
  for (const page of pages) expect(page).toMatch(/Person\|.*Used/);
  const all = pages.join("|");
  for (const row of rows) expect(all).toContain(row[0]!.words + "|");
  expect(all).toContain("₹119");
  expect(pages.at(-1)).toContain(`Page ${pages.length}`);
});

test("a long text in a PDF goes on in the next line, and none of it is lost", async () => {
  const long = "A document with a very long name that goes on and on ".repeat(8).trim();
  const file = await whole(
    pdfFile({
      title: "Print jobs",
      lines: [],
      columns: [{ head: "Document" }, { head: "Printer" }, { head: "File" }],
      rows: each([[words(long), words("Office"), words("x".repeat(400))]]),
      foot: "",
    }),
  );
  const all = (await pagesOf(file)).join(" ").replaceAll("|", " ").replace(/\s+/g, " ");
  expect(all.replaceAll(" ", "")).toContain("x".repeat(20));
  expect(all.match(/very long name/g)).toHaveLength(8);
  expect(all.replaceAll(" ", "").match(/x/g)).toHaveLength(400);
});

test("a hundred thousand rows take little memory and time", async () => {
  const many = async function* () {
    for (let n = 0; n < 100_000; n++) {
      // With the moment that nearly every report has.
      yield [
        moment(new Date(1.79e12 + n * 60_000).toISOString(), "Asia/Kolkata"),
        { words: `${n}`, value: n, format: "0" },
      ];
    }
  };
  const size = async (file: AsyncIterable<Uint8Array>) => {
    let bytes = 0;
    for await (const part of file) bytes += part.length;
    return bytes;
  };
  const started = Date.now();
  expect(await size(excelFile([{ name: "Rows", columns, rows: many() }]))).toBeGreaterThan(100_000);
  expect(
    await size(
      pdfFile({ title: "Rows", lines: [], columns: [{ head: "Person" }, { head: "Number" }], rows: many(), foot: "" }),
    ),
  ).toBeGreaterThan(100_000);
  expect(Date.now() - started).toBeLessThan(30_000);
}, 40_000);

test("a contact sheet has each picture with its words, 12 on a page, and says which one is gone", async () => {
  const jpeg = await sharp({ create: { width: 32, height: 18, channels: 3, background: "#c33" } })
    .jpeg()
    .toBuffer();
  const file = await whole(
    contactSheet({
      title: "Screenshots",
      line: "Asha Rao · 21 Dec 2026",
      foot: "Demo Exports",
      pictures: each(
        Array.from({ length: 14 }, (_, n) => ({ words: `10:${n + 10}`, jpeg: n === 3 ? undefined : jpeg })),
      ),
    }),
  );
  const pages = await pagesOf(file);
  expect(pages).toHaveLength(2);
  expect(pages[0]).toContain("Screenshots");
  expect(pages[0]).toContain("Asha Rao · 21 Dec 2026");
  expect(pages[0]).toContain("10:21");
  expect(pages[0]).not.toContain("10:22");
  expect(pages[0]!.match(/Not in the file store/g)).toHaveLength(1);
  expect(pages[1]).toContain("10:23");
  expect(pages[1]).toContain("Page 2");
  expect(file.toString("latin1").match(/\/Subtype \/Image/g)!.length).toBe(13);
});
