import { readFile } from "node:fs/promises";
import { expect, type Page } from "@playwright/test";
import { getDocument } from "pdfjs-dist/legacy/build/pdf.mjs";
import { press } from "./office";
import { box } from "./people";

/** Chooses the kind of file, and answers with what the browser saved. */
export async function fetched(page: Page, button: string, format?: "xlsx" | "pdf") {
  await press(page, button);
  if (format) await box(page, "Format").selectOption(format);
  const [download] = await Promise.all([
    page.waitForEvent("download"),
    page.getByRole("dialog").getByRole("button", { name: "Download", exact: true }).click(),
  ]);
  await expect(page.getByRole("dialog")).toHaveCount(0);
  return { name: download.suggestedFilename(), file: await readFile(await download.path()) };
}
export async function wordsOfPdf(file: Buffer) {
  const pdf = await getDocument({ data: new Uint8Array(file), verbosity: 0 }).promise;
  const pages = await Promise.all(
    Array.from({ length: pdf.numPages }, async (_, n) => (await (await pdf.getPage(n + 1)).getTextContent()).items),
  );
  return pages.flat().flatMap((item) => ("str" in item && item.str.trim() ? [item.str.trim()] : []));
}
