"use server";

import { redirect } from "next/navigation";
import { asPerson, run, sessionEnded } from "@/lib/database/clients";
import { fileStoreIsSetUp, viewLink } from "@/lib/file-store/store";
import { wayBack } from "@/modules/sign-in/server";
import { printsPage, type PrintedPage } from "./prints";

/** The page images of one print job, with links for 5 minutes. The database leaves out what the person may not open. */
export async function openPages(job: string): Promise<PrintedPage[]> {
  try {
    const found = await run<{ page: number; path: string }[]>(await asPerson(), "print_pages_of", { job });
    const isSetUp = fileStoreIsSetUp();
    return found.map(({ page, path }) => ({ page, link: isSetUp ? viewLink(path) : null }));
  } catch (error) {
    if (sessionEnded(error)) redirect(await wayBack(printsPage));
    throw error;
  }
}
